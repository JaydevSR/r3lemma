//! Durable, single-flight work. Each transition checks its attempt
//! number and writes its outcome and any document edits in a single transaction.
use super::context::AssignmentMode;
use super::context::{self, Message, Settings};
use super::records::{now, Entry, Item, Link};
use super::*;
use crate::providers;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

mod chat;
mod evidence;
pub(super) use chat::{
    branch_dismissal, check_decision, check_parent, validate_origins, Comparison,
};
pub use chat::{ChatPreview, ChatRequest, ComparisonPreview};
pub use evidence::EvidenceReview;

#[cfg(test)]
mod tests;

const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS work_runs (
    id TEXT PRIMARY KEY, record TEXT NOT NULL, pending TEXT NOT NULL
) STRICT;";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    id: String,
    project_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delegated_from: Option<DelegatedFrom>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    chat: Option<chat::Record>,
    started: String,
    state: String,
    skill: String,
    digest: String,
    settings: Settings,
    calls: usize,
    attempts: Vec<Attempt>,
    // Project edits made by this run must not invalidate another task on
    // the same item. Only uninterrupted chains of our own writes qualify.
    #[serde(default)]
    session: String,
    writes: HashMap<String, (String, String)>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DelegatedFrom {
    run_id: String,
    task_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Attempt {
    // The first call uses Run.started. Older worker records have no launch time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    launched_at: Option<String>,
    request: Message,
    title: String,
    depth: Option<String>,
    model: String,
    state: String,
    response: Value,
    note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    usage: Option<providers::Usage>,
    finding_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Progress {
    run: Run,
    project: Project,
}

pub(super) struct Active {
    project: String,
    id: String,
    number: usize,
    snapshot: String,
    call: Option<providers::Call>,
    stopping: bool,
}

impl Active {
    fn launch(run: &Run) -> Self {
        let current = &run.attempts[run.calls - 1];
        let call = (!simulated(&current.model)).then(|| {
            providers::Call::start(
                current.model.clone(),
                current.request.role.clone(),
                current.request.text.clone(),
            )
        });
        Self {
            project: run.project_id.clone(),
            id: run.id.clone(),
            number: run.calls,
            snapshot: backup::checksum(json!(run).to_string().as_bytes()),
            call,
            stopping: false,
        }
    }

    fn matches(&self, project: &str, id: &str) -> bool {
        self.project == project && self.id == id
    }
}

fn simulated(model: &str) -> bool {
    model.starts_with("Sim ")
}

pub(super) fn check_providers(
    scope: &WorkScope,
    settings: &Settings,
    messages: &[Message],
) -> Result<(), String> {
    let mut external = false;
    let lead = match scope {
        WorkScope::Rework { .. } => &["Sim Editor"][..],
        WorkScope::Delegate { .. } => &["Sim Reviewer", "Sim Analyst"][..],
        _ => &["Sim Planner", "Sim Coordinator"][..],
    };
    let manual = settings.mode == AssignmentMode::Manual
        && matches!(
            scope,
            WorkScope::Batch | WorkScope::Selected { .. } | WorkScope::Retry { .. }
        );
    if !settings.local_only.is_empty() && !manual && !local(&settings.model) {
        return Err("Local-only tasks require a local planner or Manual assignment.".into());
    }
    for message in messages.iter().filter(|m| {
        m.role == "worker"
            && matches!(
                scope,
                WorkScope::Batch | WorkScope::Selected { .. } | WorkScope::Retry { .. }
            )
    }) {
        let id = message.task_id.as_deref().ok_or("Missing task.")?;
        if !settings
            .workers
            .iter()
            .any(|model| allowed(settings, id, model))
        {
            return Err(
                "Choose an eligible worker for every task. Check pins and local-only restrictions."
                    .into(),
            );
        }
    }
    if !manual && !lead.contains(&settings.model.as_str()) {
        providers::check(&settings.model)?;
        external = true;
    }
    for worker in &settings.workers {
        if !matches!(worker.as_str(), "Sim Analyst" | "Sim Reviewer") {
            providers::check(worker)?;
            external = true;
        }
    }
    if external && settings.scenario != "normal" {
        return Err("Choose Normal reply to use a provider outside the simulator.".into());
    }
    if external && messages.iter().any(|m| m.text.len() > 500_000) {
        return Err("A request exceeds 500 KB. Select less material.".into());
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Assignment {
    task_id: String,
    item_id: String,
    depth: String,
    worker: String,
}

fn error(e: rusqlite::Error) -> String {
    format!("Could not access the run history. {e}")
}

fn uid() -> String {
    Uuid::new_v4().to_string()
}

fn entry(body: String) -> Entry {
    Entry {
        id: uid(),
        created: now(),
        body,
        extra: Default::default(),
    }
}

fn save(db: &Connection, run: &Run, pending: &Value) -> Result<(), String> {
    db.execute(
        "INSERT INTO work_runs (id,record,pending) VALUES (?1,?2,?3)
        ON CONFLICT(id) DO UPDATE SET record=excluded.record,pending=excluded.pending",
        params![run.id, json!(run), pending.to_string()],
    )
    .map_err(error)?;
    Ok(())
}

fn read(db: &Connection, id: &str) -> Result<(Run, Value), String> {
    let (record, pending): (String, String) = db
        .query_row(
            "SELECT record,pending FROM work_runs WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|err| match err {
            rusqlite::Error::QueryReturnedNoRows => {
                "The original run and its recorded request are unavailable in this project.".into()
            }
            other => error(other),
        })?;
    serde_json::from_str(&record)
        .and_then(|run| serde_json::from_str(&pending).map(|p| (run, p)))
        .map_err(|e| format!("Invalid run record. {e}"))
}

pub(super) fn delegation_source(
    db: &Connection,
    project: &str,
    run_id: &str,
    task_id: &str,
) -> Result<(Message, String), String> {
    let (mut parent, _) = read(db, run_id)?;
    let invalid = "Choose a completed answer from this project.";
    if parent.id != run_id || parent.project_id != project {
        return Err(invalid.into());
    }
    let index = parent.completed_answer(task_id).ok_or(invalid)?;
    let attempt = parent.attempts.swap_remove(index);
    let Value::String(answer) = attempt.response else {
        return Err(invalid.into());
    };
    Ok((attempt.request, answer))
}

pub(super) fn retry_restrictions(
    db: &Connection,
    id: &str,
    settings: &mut Settings,
) -> Result<(), String> {
    let (parent, _) = read(db, id)?;
    settings.pins = parent.settings.pins;
    settings.local_only = parent.settings.local_only;
    Ok(())
}

pub(super) fn check_retry(
    db: &Connection,
    project: &str,
    id: &str,
    requests: &[Message],
) -> Result<(), String> {
    let (mut original, _) = read(db, id)?;
    // A restart can leave the last committed attempt in flight. A new run
    // cannot launch while there is still an active owner in this process.
    original.interrupt(false);
    if original.id != id
        || original.project_id != project
        || !original.is_batch()
        || requests.iter().any(|m| {
            !original.attempts.iter().any(|a| {
                a.request.role == "worker"
                    && a.request.task_id == m.task_id
                    && a.request.item_id == m.item_id
                    && matches!(a.state.as_str(), "Interrupted" | "Failed" | "Not started")
            })
        })
    {
        return Err("Choose only unfinished assignments from this run.".into());
    }
    Ok(())
}

fn validate_settings(scope: &WorkScope, settings: &Settings, count: usize) -> Result<(), String> {
    let mode = settings.scenario.as_str();
    let valid = match scope {
        WorkScope::Delegate { .. } => {
            count == 1
                && settings.workers.is_empty()
                && settings.limit == 1
                && settings.preferences.is_empty()
                && matches!(mode, "normal" | "delayed")
        }
        WorkScope::Rework { .. } => {
            settings.workers.is_empty()
                && settings.limit == 1
                && settings.instructions.is_empty()
                && settings.preferences.is_empty()
                && matches!(
                    mode,
                    "normal" | "partial" | "noop" | "malformed" | "delayed"
                )
        }
        WorkScope::Batch | WorkScope::Selected { .. } | WorkScope::Retry { .. } => {
            if count < 2 {
                return Err("Mark at least one unfinished task.".into());
            }
            let count = count - usize::from(settings.mode == AssignmentMode::Manual);
            if settings.limit > 50 || (settings.limit as usize) < count {
                return Err(format!(
                    "Allow {count} calls including planning, with a maximum of 50."
                ));
            }
            let mut workers = HashSet::new();
            !settings.workers.is_empty()
                && settings.workers.iter().all(|w| workers.insert(w))
                && matches!(
                    mode,
                    "normal"
                        | "missing"
                        | "duplicate"
                        | "extra"
                        | "wrongDepth"
                        | "unapproved"
                        | "failure"
                        | "delayed"
                )
        }
        WorkScope::Context { .. } => false,
    };
    if !valid {
        return Err("Check the model and allowed workers before launching.".into());
    }
    Ok(())
}

fn local(model: &str) -> bool {
    simulated(model) || model.starts_with("local:")
}
fn allowed(settings: &Settings, id: &str, model: &str) -> bool {
    settings.workers.iter().any(|m| m == model)
        && settings
            .pins
            .get(id)
            .map_or(settings.mode != AssignmentMode::Manual, |pin| pin == model)
        && (!settings.local_only.iter().any(|task| task == id) || local(model))
}

fn task(attempt: &Attempt) -> &str {
    attempt.request.task_id.as_deref().unwrap_or_default()
}

// Local fixtures exercise the same validation path as a well-formed plan.
fn plan(tasks: &[Attempt], settings: &Settings) -> Value {
    let mut schedule: Vec<_> = tasks
        .iter()
        .enumerate()
        .map(|(index, a)| Assignment {
            task_id: task(a).into(),
            item_id: a.request.item_id.clone().unwrap(),
            depth: a.depth.clone().unwrap(),
            worker: settings
                .workers
                .iter()
                .cycle()
                .skip(index)
                .take(settings.workers.len())
                .find(|m| allowed(settings, task(a), m))
                .cloned()
                .unwrap_or_default(),
        })
        .collect();
    match settings.scenario.as_str() {
        "missing" => {
            schedule.pop();
        }
        "duplicate" => schedule.push(schedule[0].clone()),
        "extra" => schedule.push(Assignment {
            task_id: uid(),
            ..schedule[0].clone()
        }),
        "wrongDepth" => {
            schedule[0].depth = if schedule[0].depth == "Quick assessment" {
                "Detailed analysis"
            } else {
                "Quick assessment"
            }
            .into()
        }
        "unapproved" => schedule[0].worker = "Unknown worker".into(),
        _ => {}
    }
    json!(schedule)
}

fn validate_plan(
    tasks: &[Attempt],
    settings: &Settings,
    value: &Value,
) -> Result<Vec<Assignment>, String> {
    let schedule: Vec<Assignment> = serde_json::from_value(value.clone())
        .map_err(|_| "The orchestrator returned an invalid assignment.")?;
    let mut remaining: HashMap<_, _> = tasks.iter().map(|a| (task(a), a)).collect();
    for a in &schedule {
        let expected = remaining
            .remove(a.task_id.as_str())
            .ok_or("The schedule contains a duplicate or extra task.")?;
        if expected.request.item_id.as_ref() != Some(&a.item_id)
            || expected.depth.as_ref() != Some(&a.depth)
        {
            return Err("The schedule changed an item or its approved depth.".into());
        }
        if !allowed(settings, &a.task_id, &a.worker) {
            return Err("The schedule assigned an unapproved worker.".into());
        }
    }
    if !remaining.is_empty() {
        return Err("The schedule omitted a marked task.".into());
    }
    if schedule.len() + usize::from(settings.mode != AssignmentMode::Manual)
        > settings.limit as usize
    {
        return Err("The schedule exceeds the call limit.".into());
    }
    Ok(schedule)
}

fn worker(a: &Attempt) -> Value {
    // This is a local rehearsal, not a generated research conclusion.
    let check = match a.depth.as_deref() {
        Some("Quick assessment") => "Identify the main assumption and check it against the stated objective.",
        Some("Detailed analysis") => "Show the calculation, check units and record the limits of the comparison.",
        Some("Exploratory research") => "Compare alternative explanations and list the observations that would distinguish them.",
        Some("Publication-ready") => "Check each claim against its source and state the limitations before publication.",
        _ => "Isolate the requested comparison and verify it against the selected material.",
    };
    let evidence = a.request.evidence_ids.len();
    json!(format!("Simulated review of “{}”\n{}\nLinked items included: {evidence}. No research was performed.",a.title,check))
}

fn find<'a>(doc: &'a Document, id: &str) -> Option<&'a Item> {
    doc.items.iter().find(|i| i.id == id)
}

impl Run {
    fn is_batch(&self) -> bool {
        self.delegated_from.is_none()
            && self.attempts.first().is_some_and(|a| {
                a.request.role == "orchestrator"
                    || (self.settings.mode == AssignmentMode::Manual && a.request.role == "worker")
            })
    }

    // History can also come from a backup. Each task or turn ID must
    // identify exactly one original answer, including in an interrupted batch.
    fn completed_answer(&self, task_id: &str) -> Option<usize> {
        let conversation = self.chat.is_some()
            && self.state == "Completed"
            && self.delegated_from.is_none()
            && self.attempts.len() == 1;
        if (!self.is_batch() && !conversation)
            || task_id.is_empty()
            || self.calls > self.attempts.len()
        {
            return None;
        }
        let mut matches = self
            .attempts
            .iter()
            .enumerate()
            .filter(|(_, a)| a.request.task_id.as_deref() == Some(task_id));
        let (index, attempt) = matches.next()?;
        (matches.next().is_none()
            && index < self.calls
            && attempt.request.role
                == if conversation {
                    "conversation"
                } else {
                    "worker"
                }
            && attempt.state == "Completed"
            && !attempt.request.text.trim().is_empty()
            && attempt
                .request
                .item_id
                .as_deref()
                .is_some_and(|id| !id.is_empty())
            && attempt
                .response
                .as_str()
                .is_some_and(|text| !text.trim().is_empty()))
        .then_some(index)
    }

    fn new(
        doc: &Document,
        scope: &WorkScope,
        preview: WorkPreview,
    ) -> Result<(Self, Value), String> {
        if let Some(reason) = preview.blocked {
            return Err(reason);
        }
        let settings = preview.settings;
        validate_settings(scope, &settings, preview.messages.len())?;
        let delegated_from = match scope {
            WorkScope::Delegate {
                run_id, task_id, ..
            } => Some(DelegatedFrom {
                run_id: run_id.clone(),
                task_id: task_id.clone(),
            }),
            _ => None,
        };
        let mut attempts = vec![];
        for request in preview.messages {
            let item = request.item_id.as_ref().and_then(|id| find(doc, id));
            let (title, depth) = if delegated_from.is_some() {
                ("Independent review".into(), None)
            } else if let Some(id) = &request.task_id {
                let t = item.unwrap().tasks.iter().find(|t| t.id == *id).unwrap();
                (t.title.clone(), Some(t.depth.clone()))
            } else {
                (
                    item.map(|i| i.title.clone())
                        .unwrap_or("Assignment plan".into()),
                    None,
                )
            };
            let first = attempts.is_empty();
            attempts.push(Attempt {
                launched_at: None,
                request,
                title,
                depth,
                model: if first {
                    settings.model.clone()
                } else {
                    String::new()
                },
                state: if first { "Working" } else { "Waiting" }.into(),
                response: Value::Null,
                note: String::new(),
                usage: None,
                finding_id: None,
            });
        }
        let pending = match scope {
            WorkScope::Delegate { .. } => {
                if simulated(&settings.model) {
                    json!("Simulated independent review. Check the worker’s assumptions and evidence against the approved request. No research was performed.")
                } else {
                    Value::Null
                }
            }
            WorkScope::Rework { item_id } => {
                let item = find(doc, item_id).ok_or("The target is missing.")?;
                if !item
                    .comments
                    .iter()
                    .any(|c| c.kind == "instruction" && !c.resolved)
                {
                    return Err("Add an open instruction before reworking this item.".into());
                }
                if simulated(&settings.model) {
                    rework::simulate(item, &settings.scenario)
                } else {
                    Value::Null
                }
            }
            WorkScope::Batch | WorkScope::Selected { .. } | WorkScope::Retry { .. } => {
                if settings.mode == AssignmentMode::Manual {
                    attempts.remove(0);
                    for a in &mut attempts {
                        a.model = settings
                            .pins
                            .get(task(a))
                            .ok_or("Assign every task.")?
                            .clone();
                    }
                    attempts[0].state = "Working".into();
                    if simulated(&attempts[0].model) {
                        worker(&attempts[0])
                    } else {
                        Value::Null
                    }
                } else if simulated(&settings.model) {
                    plan(&attempts[1..], &settings)
                } else {
                    Value::Null
                }
            }
            WorkScope::Context { .. } => return Err("A context preview cannot run.".into()),
        };
        Ok((
            Self {
                id: uid(),
                project_id: doc.id.clone(),
                delegated_from,
                chat: None,
                started: now(),
                state: "Working".into(),
                skill: context::SKILL.into(),
                digest: preview.digest,
                settings,
                calls: 1,
                attempts,
                session: String::new(),
                writes: HashMap::new(),
            },
            pending,
        ))
    }

    fn unchanged(&self, doc: &Document, expected: &Message) -> bool {
        let Some(id) = &expected.item_id else {
            return false;
        };
        let scope = if let Some(tid) = &expected.task_id {
            if !find(doc, id).is_some_and(|i| {
                i.tasks
                    .iter()
                    .any(|t| &t.id == tid && t.selected && !t.done)
            }) {
                return false;
            }
            WorkScope::Context {
                item_id: id.clone(),
                task_id: Some(tid.clone()),
            }
        } else {
            WorkScope::Rework {
                item_id: id.clone(),
            }
        };
        let Ok(mut current) = context::messages(doc, &scope, &self.settings) else {
            return false;
        };
        let Some(mut message) = current.pop() else {
            return false;
        };
        for source in &mut message.sources {
            if let Some((before, after)) = self.writes.get(&source.id) {
                if source.revision == *after {
                    source.revision.clone_from(before);
                }
            }
        }
        message == *expected
    }

    fn apply(&mut self, doc: &mut Document, index: usize) -> Result<bool, String> {
        if let Some(record) = &mut self.chat {
            record.accept(&mut self.attempts[index], doc)?;
            return Ok(false);
        }
        let call = &self.attempts[index];
        if self.delegated_from.is_some() {
            // A review uses the worker response schema but never owns a task.
            if call
                .response
                .as_str()
                .is_none_or(|text| text.trim().is_empty())
            {
                return Err("Invalid review result.".into());
            }
            self.attempts[index].note = "Independent review saved in run history.".into();
            return Ok(false);
        }
        if call.request.role == "orchestrator" {
            let schedule = validate_plan(&self.attempts[1..], &self.settings, &call.response)?;
            let mut workers: HashMap<_, _> = self
                .attempts
                .drain(1..)
                .map(|a| (task(&a).to_owned(), a))
                .collect();
            for choice in schedule {
                let mut a = workers.remove(&choice.task_id).unwrap();
                a.model = choice.worker;
                self.attempts.push(a);
            }
            self.attempts[0].note = "All assignments validated.".into();
            return Ok(false);
        }
        if !self.unchanged(doc, &call.request) {
            let a = &mut self.attempts[index];
            a.note = "The target or an input changed. The reply is saved here for review. Your edits were kept.".into();
            a.state = "Needs review".into();
            return Ok(false);
        }
        let a = &mut self.attempts[index];
        let item = doc
            .items
            .iter_mut()
            .find(|i| Some(&i.id) == a.request.item_id.as_ref())
            .unwrap();
        let now = now();
        if let Some(task_id) = &a.request.task_id {
            let t = item.tasks.iter_mut().find(|t| t.id == *task_id).unwrap();
            let text = a.response.as_str().ok_or("Invalid worker result.")?;
            let old = t
                .result
                .replace(text.into())
                .map(|r| format!("\nPrevious result — {r}"))
                .unwrap_or_default();
            t.selected = false;
            t.extra.insert("resultRunId".into(), json!(self.id));
            item.history.insert(
                0,
                entry(format!(
                    "Result for “{}” · {}\n{text}{old}",
                    t.title, a.model
                )),
            );
            a.note = "Saved for review. The task left the batch.".into();
        } else {
            a.note = rework::apply(item, &a.response)?;
        }
        let previous = item.updated.clone();
        let first = self
            .writes
            .get(&item.id)
            .filter(|(_, after)| after == &previous)
            .map(|(before, _)| before.clone())
            .unwrap_or(previous);
        self.writes.insert(item.id.clone(), (first, now.clone()));
        item.updated.clone_from(&now);
        doc.updated = now;
        doc.title = doc.root().title.clone();
        doc.last_run_id = Some(self.id.clone());
        Ok(true)
    }

    fn interrupt(&mut self, stopped: bool) {
        if self.state != "Working" {
            return;
        }
        self.state = if stopped { "Stopped" } else { "Interrupted" }.into();
        for a in &mut self.attempts {
            match a.state.as_str() {
                "Working" => {
                    a.state = "Interrupted".into();
                    a.note = if stopped {
                        "Stopped by the researcher. No reply was applied."
                    } else {
                        "The app closed before a reply was saved. This call may have run. Check before retrying."
                    }.into();
                }
                "Waiting" => a.state = "Not started".into(),
                _ => {}
            }
        }
    }

    fn fail(&mut self, reason: String) {
        self.state = "Failed".into();
        let attempt = &mut self.attempts[self.calls - 1];
        attempt.state = "Failed".into();
        attempt.note = reason;
        for waiting in &mut self.attempts[self.calls..] {
            waiting.state = "Not started".into();
        }
    }

    fn finish(&mut self, doc: &mut Document, pending: Value) -> (Value, bool) {
        let index = self.calls - 1;
        if self.settings.scenario == "failure" && index == 2 {
            self.fail(
                "The simulated worker failed. Review the remaining tasks before retrying.".into(),
            );
            return (Value::Null, false);
        }
        self.attempts[index].response = pending;
        let changed = match self.apply(doc, index) {
            Ok(changed) => changed,
            Err(reason) => {
                if simulated(&self.attempts[index].model) {
                    self.fail(reason);
                } else {
                    self.attempts[index].response = Value::Null;
                    self.fail("Invalid provider reply. Check the requested fields, task IDs and assignments.".into());
                }
                return (Value::Null, false);
            }
        };
        if self.attempts[index].state == "Working" {
            self.attempts[index].state = "Completed".into();
        }
        if index == 0
            && self.attempts[0].request.role == "orchestrator"
            && self.settings.mode == AssignmentMode::Supervised
        {
            self.state = "Awaiting approval".into();
            return (Value::Null, changed);
        }
        if self
            .attempts
            .get(self.calls)
            .is_some_and(|a| !self.unchanged(doc, &a.request))
        {
            self.state = "Needs review".into();
            for a in &mut self.attempts[self.calls..] {
                a.state = "Not started".into();
                a.note = "Inputs changed before dispatch. Review a new preview.".into();
            }
            return (Value::Null, changed);
        }
        if let Some(next) = self.attempts.get_mut(self.calls) {
            next.launched_at = Some(now());
            next.state = "Working".into();
            self.calls += 1;
            return (
                if simulated(&next.model) {
                    worker(next)
                } else {
                    Value::Null
                },
                changed,
            );
        }
        self.state = if self.attempts.iter().any(|a| a.state == "Needs review") {
            "Needs review"
        } else {
            "Completed"
        }
        .into();
        (Value::Null, changed)
    }
}

impl Storage {
    pub fn start_simulation(
        &self,
        id: String,
        scope: WorkScope,
        digest: String,
    ) -> Result<Run, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        if active.is_some() || self.generating()? {
            return Err("Another run is active.".into());
        }
        let (_, run) = self.transaction(id, |db, p| {
            let preview = context::review(
                &self.roles(&p.document.id)?,
                db,
                &p.document,
                &scope,
                None,
                None,
            )?;
            if !preview.current || preview.digest != digest {
                return Err("The approved preview changed. Refresh it before starting.".into());
            }
            db.execute_batch(SCHEMA).map_err(error)?;
            let (mut run, pending) = Run::new(&p.document, &scope, preview)?;
            run.session = self.roles(&p.document.id)?.session(&run.settings);
            save(db, &run, &pending)?;
            // A confirmation is single-use, even when the first call fails
            // before a project edit. Retain the settings for the next review.
            db.execute(
                "UPDATE work_previews SET snapshot=json_set(snapshot,'$.used',1) WHERE scope=?1",
                [serde_json::to_string(&scope).map_err(|e| e.to_string())?],
            )
            .map_err(error)?;
            Ok((run, false))
        })?;
        *active = Some(Active::launch(&run));
        Ok(run)
    }

    pub fn decide_plan(
        &self,
        id: String,
        run_id: String,
        assignments: Option<std::collections::BTreeMap<String, String>>,
    ) -> Result<Run, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        if active.is_some() || self.generating()? {
            return Err("Another run is active.".into());
        }
        let (_, run) = self.transaction(id, |db, project| {
            let (mut run, _) = read(db, &run_id)?;
            if run.id != run_id
                || run.project_id != project.document.id
                || run.state != "Awaiting approval"
                || run.calls != 1
                || !run.is_batch()
                || run.settings.mode != AssignmentMode::Supervised
                || run.attempts.len() < 2
            {
                return Err("This plan is no longer awaiting approval.".into());
            }
            let mut pending = Value::Null;
            if let Some(choices) = assignments {
                let settings = &run.settings;
                let tasks = &run.attempts[1..];
                validate_settings(&WorkScope::Batch, settings, run.attempts.len())?;
                validate_plan(tasks, settings, &run.attempts[0].response)?;
                let stale = tasks.iter().any(|a| {
                    a.state != "Waiting" || !run.unchanged(&project.document, &a.request)
                });
                if choices.len() != tasks.len()
                    || self.roles(&run.project_id)?.session(settings) != run.session
                    || stale
                {
                    return Err("Inputs or account changed. Reject this plan and review the unfinished tasks again.".into());
                }
                for a in &mut run.attempts[1..] {
                    let model = choices.get(task(a))
                        .filter(|m| allowed(settings, task(a), m))
                        .ok_or("Check the assigned workers, pins and restrictions.")?;
                    if !simulated(model) {
                        providers::check(model)?;
                    }
                    a.model = model.clone();
                }
                run.calls = 2;
                run.attempts[1].launched_at = Some(now());
                run.state = "Working".into();
                run.attempts[1].state = "Working".into();
                if simulated(&run.attempts[1].model) {
                    pending = worker(&run.attempts[1]);
                }
            } else {
                run.state = "Rejected".into();
                for a in &mut run.attempts[1..] {
                    a.state = "Not started".into();
                }
            }
            save(db, &run, &pending)?;
            Ok((run, false))
        })?;
        if run.state == "Working" {
            *active = Some(Active::launch(&run));
        }
        Ok(run)
    }

    pub fn stop_run(&self, id: String, run_id: String) -> Result<Run, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        let current = active
            .as_mut()
            .filter(|a| a.matches(&id, &run_id))
            .ok_or("This run is no longer active.")?;
        current.stopping = true;
        if let Some(call) = &current.call {
            call.cancel();
        }
        let (_, run) = self.transaction(id, |db, p| {
            let (mut run, _) = read(db, &run_id)?;
            if run.id != run_id || run.project_id != p.document.id || run.state != "Working" {
                return Err("This run is no longer active.".into());
            }
            run.interrupt(true);
            save(db, &run, &Value::Null)?;
            Ok((run, false))
        })?;
        *active = None;
        Ok(run)
    }

    // Clone only the notification handle. The reply stays with the attempt
    // until advance_simulation commits it, even if a save has to be retried.
    pub fn pending_reply(
        &self,
        id: &str,
        run: &str,
        attempt: usize,
    ) -> Result<Option<tokio::sync::watch::Receiver<bool>>, String> {
        let active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        Ok(active
            .as_ref()
            .filter(|a| a.matches(id, run) && a.number == attempt && !a.stopping)
            .and_then(|a| a.call.as_ref())
            .filter(|call| call.reply().is_none())
            .map(providers::Call::completion))
    }

    pub fn advance_simulation(
        &self,
        id: String,
        run_id: String,
        attempt: usize,
    ) -> Result<Progress, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        let current = active
            .as_ref()
            .filter(|a| a.matches(&id, &run_id) && a.number == attempt);
        let (project, run) = self.transaction(id, |db, p| {
            let (mut run, pending) = read(db, &run_id)?;
            if run.project_id != p.document.id || run.id != run_id || run.state == "Interrupted" {
                return Err("This attempt is no longer active.".into());
            }
            let Some(live) = current else {
                if run.state != "Working" || run.calls != attempt {
                    return Ok((run, false));
                }
                return Err("This attempt is no longer active.".into());
            };
            if live.stopping || live.snapshot != backup::checksum(json!(run).to_string().as_bytes())
            {
                return Err("This attempt is no longer active.".into());
            }
            let reply = match &live.call {
                Some(call) => match call.reply() {
                    Some(outcome) => outcome.clone(),
                    None => return Ok((run, false)),
                },
                None if run.chat.is_some() => Ok(json!({
                    "answer": "Simulation only. This demonstrates saving a reply. No model evaluated your question or evidence."
                })),
                None => Ok(pending),
            };
            run.attempts[attempt - 1].usage = live
                .call
                .as_ref()
                .and_then(|call| call.usage.get())
                .cloned();
            let (pending, changed) = match reply {
                Ok(value) => run.finish(&mut p.document, value),
                Err(reason) => {
                    run.fail(reason);
                    (Value::Null, false)
                }
            };
            if let Some(record) = &run.chat {
                record.deliver(&run, &mut p.journal, db)?;
            }
            save(db, &run, &pending)?;
            Ok((run, changed))
        })?;
        if current.is_some() {
            if run.state != "Working" {
                *active = None;
            } else if run.calls == attempt + 1 {
                *active = Some(Active::launch(&run));
            }
        }
        Ok(Progress { run, project })
    }

    pub fn run_history(&self, id: String) -> Result<Vec<Run>, String> {
        let active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        let location = lookup(&self.registry()?, &id)?;
        let db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let live = active
            .as_ref()
            .filter(|a| a.project == id)
            .map(|a| a.id.as_str());
        read_history(&db, &id, live)
    }

    pub fn promote_result(
        &self,
        id: String,
        run_id: String,
        task_id: String,
        reviewed_changes: Option<String>,
    ) -> Result<Progress, String> {
        let active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        if active.as_ref().is_some_and(|a| a.project == id) {
            return Err("Wait for the current run to finish.".into());
        }
        let (project, run) = self.transaction(id, |db, p| {
            let (mut run, _) = read(db, &run_id)?;
            run.interrupt(false);
            if run.project_id != p.document.id || run.id != run_id {
                return Err("Wait for this project’s run to finish.".into());
            }
            let index = run
                .completed_answer(&task_id)
                .ok_or("Select a completed answer.")?;
            let attempt = &mut run.attempts[index];
            if attempt.finding_id.is_some() {
                return Ok((run, false));
            }
            let review = attempt.compare_evidence(&p.document, &run_id, run.chat.as_ref())?;
            if let Some(reason) = review.blocked {
                return Err(reason);
            }
            if review.digest != reviewed_changes {
                return Err(
                    "The evidence changed. Compare the latest inputs before promoting this answer."
                        .into(),
                );
            }
            attempt.promote(&mut p.document, &run_id, &task_id)?;
            save(db, &run, &Value::Null)?;
            Ok((run, true))
        })?;
        Ok(Progress { run, project })
    }
}

impl Attempt {
    fn promote(&mut self, doc: &mut Document, run_id: &str, task_id: &str) -> Result<(), String> {
        let source = self
            .request
            .item_id
            .as_ref()
            .ok_or("This result has no source.")?;
        let evidence = &self.request.evidence_ids;
        let conversation = self.request.role == "conversation";
        let title = if conversation {
            "Finding from conversation".to_owned()
        } else {
            self.title.clone()
        };
        let finding_id = uid();
        let stamp = now();
        let origin = json!({
            "runId": run_id, "taskId": task_id, "itemId": source, "sources": self.request.sources
        });
        doc.items.push(Item {
            id: finding_id.clone(),
            kind: "Result".into(),
            title: title.clone(),
            status: "In review".into(),
            parent_id: None,
            objective: String::new(),
            summary: self.response.as_str().ok_or("No result text.")?.into(),
            guidance: String::new(),
            updated: stamp.clone(),
            tasks: vec![],
            comments: vec![],
            history: vec![entry(if conversation {
                format!(
                    "Promoted for review from a conversation · {} · run {run_id} · turn {task_id}",
                    self.model
                )
            } else {
                format!(
                    "Promoted for review from “{}” · {} · run {run_id} · task {task_id}",
                    self.title, self.model
                )
            })],
            context_ids: Some(evidence.clone()),
            extra: [("origin".into(), origin)].into_iter().collect(),
        });
        doc.links.push(Link {
            id: uid(),
            from: source.clone(),
            to: finding_id.clone(),
            label: "Reports".into(),
            locator: Some(title),
        });
        for id in evidence {
            doc.links.push(Link {
                id: uid(),
                from: finding_id.clone(),
                to: id.clone(),
                label: "Uses".into(),
                locator: None,
            });
        }
        doc.updated = stamp;
        self.finding_id = Some(finding_id);
        Ok(())
    }
}

pub(super) fn read_history(
    db: &Connection,
    id: &str,
    active: Option<&str>,
) -> Result<Vec<Run>, String> {
    if !db.table_exists(None, "work_runs").map_err(error)? {
        return Ok(vec![]);
    }
    let mut query = db
        .prepare("SELECT record FROM work_runs ORDER BY rowid DESC")
        .map_err(error)?;
    let rows = query
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(error)?;
    let mut history = vec![];
    for record in rows {
        let mut run: Run = serde_json::from_str(&record.map_err(error)?)
            .map_err(|e| format!("Invalid run history. {e}"))?;
        if run.attempts.is_empty()
            || run.calls == 0
            || run.calls > run.attempts.len()
            || run.attempts.len() > 50
            || run.id.is_empty()
        {
            return Err("Invalid run history. Check the recorded attempts.".into());
        }
        if run.project_id != id {
            return Err("Run belongs to another project.".into());
        }
        if active != Some(&run.id) {
            run.interrupt(false);
        }
        history.push(run);
    }
    // Restore rewrites the project ID, but keeps both run IDs and task IDs.
    // A standalone review must still point at an answer in this history.
    let runs: HashMap<_, _> = history.iter().map(|run| (&run.id, run)).collect();
    for run in &history {
        let Some(origin) = &run.delegated_from else {
            continue;
        };
        let invalid = "Invalid run history. Check the original answer.";
        let parent = runs.get(&origin.run_id).ok_or(invalid)?;
        let index = parent.completed_answer(&origin.task_id).ok_or(invalid)?;
        let source = &parent.attempts[index].request;
        let [review] = run.attempts.as_slice() else {
            return Err(invalid.into());
        };
        if review.request.role != "worker"
            || review.request.task_id != source.task_id
            || review.request.item_id != source.item_id
            || review.finding_id.is_some()
        {
            return Err(invalid.into());
        }
    }
    Ok(history)
}

// The original answer is still in history after its promoted finding is
// deleted. Remove the navigation target and permit a fresh promotion.
pub(super) fn unlink_finding(db: &Connection, run_id: &str, item: &str) -> Result<(), String> {
    // Imported documents can retain an origin without its private run.
    if !db.table_exists(None, "work_runs").map_err(error)?
        || !db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM work_runs WHERE id=?1)",
                [run_id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(error)?
    {
        return Ok(());
    }
    let (mut run, pending) = read(db, run_id)?;
    if let Some(attempt) = run
        .attempts
        .iter_mut()
        .find(|a| a.finding_id.as_deref() == Some(item))
    {
        attempt.finding_id = None;
        save(db, &run, &pending)?;
    }
    Ok(())
}

pub(super) fn delete_discussion_runs(
    db: &Connection,
    project: &mut Project,
    mut ids: HashSet<String>,
) -> Result<(), String> {
    // A standalone review cannot survive the answer it reviews.
    let history = read_history(db, &project.document.id, None)?;
    for run in history.iter().rev() {
        if run
            .delegated_from
            .as_ref()
            .is_some_and(|origin| ids.contains(&origin.run_id))
        {
            ids.insert(run.id.clone());
        }
    }
    for item in &project.document.items {
        if item
            .extra
            .get("origin")
            .and_then(|o| o["runId"].as_str())
            .is_some_and(|id| ids.contains(id))
        {
            return Err(format!(
                "The finding “{}” needs an answer in this discussion. Remove that finding first.",
                item.title
            ));
        }
    }
    for id in &ids {
        db.execute("DELETE FROM work_runs WHERE id=?1", [id])
            .map_err(error)?;
    }
    if project
        .document
        .last_run_id
        .as_ref()
        .is_some_and(|id| ids.contains(id))
    {
        project.document.last_run_id = None;
    }
    validate_origins(
        &project.journal,
        &read_history(db, &project.document.id, None)?,
    )
}

// Archive outcomes and their source snapshots. A restored copy has its own
// identity and can never deliver a reply that was pending in the original.
pub(super) fn write_history(db: &Connection, id: &str, history: Vec<Run>) -> Result<(), String> {
    if !history.is_empty() {
        db.execute_batch(SCHEMA).map_err(error)?;
        for mut run in history.into_iter().rev() {
            run.project_id = id.to_owned();
            save(db, &run, &Value::Null)?;
        }
    }
    Ok(())
}
