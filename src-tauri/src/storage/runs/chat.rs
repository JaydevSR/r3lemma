//! One approved conversation turn is one durable run. It has no task or
//! planner. Work history owns the answer and the exact outbound text.
use super::super::conversation::{Excerpt, Turn};
use super::*;
mod comparison;
pub(in crate::storage) use comparison::Comparison;
pub use comparison::ComparisonPreview;
#[cfg(test)]
mod tests;

const INSTRUCTION: &str = "conversation.v1";
const RULES: &str = include_str!("chat/conversation-v1.txt");

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatRequest {
    input: Submission,
    model: String,
    #[serde(default)]
    inherit: bool,
    #[serde(default)]
    project_sources: Vec<String>,
    #[serde(default)]
    excluded: Vec<String>,
    #[serde(default)]
    only_question: bool,
    #[serde(default)]
    retry_run: Option<String>,
    #[serde(default)]
    section: Option<String>,
    #[serde(default)]
    files: Vec<selections::Binding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pdfs: Vec<PassageBinding>,
}

#[derive(Serialize)]
struct Destination {
    settings: Settings,
    session: String,
    limit: usize,
    // Bind a catalog alias to the actual model and reported capacity, even
    // when the app's byte limit is lower. Manual model IDs can be uncatalogued.
    resolved: Option<(String, Option<u64>)>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatPreview {
    digest: String,
    text: String,
    limit: usize,
    record: Record,
    omitted: Vec<String>,
    #[serde(skip)]
    settings: Settings,
    #[serde(skip)]
    session: String,
    #[serde(skip)]
    owner: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Record {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    comparison: Option<comparison::Link>,
    materials: Vec<Material>,
    history: Vec<String>,
    // Older, already recorded requests have no omission report. Never infer
    // one later from mutable destinations, sources or retried answers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    omissions: Option<Vec<Omission>>,
    guidance: Vec<String>,
    citations: Vec<Citation>,
    suggestions: Vec<Suggestion>,
    title: Option<String>,
    topic: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum OmittedKind {
    Excerpt,
    Exchange,
    EarlierSource,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum OmissionReason {
    Excluded,
    QuestionOnly,
    MissingReply,
    UnfinishedReply,
    DoesNotFit,
    AfterLimit,
    NotReattached,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Omission {
    id: String,
    kind: OmittedKind,
    reason: OmissionReason,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    bytes: Option<usize>,
    remaining: Option<usize>,
    attempt: Option<String>,
}

fn source_text(id: &str, title: &str, locator: &str, revision: Option<&str>, body: &str) -> String {
    let revision = revision
        .map(|r| format!(" · revision {r}"))
        .unwrap_or_default();
    format!("Source id {id} · {title} · locator [{locator}]{revision}\n{body}\n\n")
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Material {
    id: String,
    title: String,
    text: String,
    locator: String,
    revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    // For validated edit proposals. Kept independently of the formatted text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    body: Option<String>,
}
impl From<&Excerpt> for Material {
    fn from(e: &Excerpt) -> Self {
        Self {
            id: e.id.clone(),
            title: e.title.clone(),
            text: e.text.clone(),
            locator: e.locator.clone(),
            revision: None,
            kind: None,
            body: None,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Citation {
    id: String,
    locator: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Suggestion {
    kind: String,
    target_id: String,
    revision: String,
    quote: String,
    text: String,
}

impl Suggestion {
    fn current(&self, doc: &Document) -> bool {
        self.target_id.is_empty()
            || find(doc, &self.target_id).is_some_and(|item| {
                item.updated == self.revision
                    && match self.kind.as_str() {
                        "cite" => {
                            item.kind == "Reference"
                                && self.quote
                                    == item
                                        .extra
                                        .get("locator")
                                        .and_then(Value::as_str)
                                        .unwrap_or_default()
                        }
                        "object" => {
                            item.kind == "Result" && unique_quote(&item.summary, &self.quote)
                        }
                        _ => unique_quote(&item.summary, &self.quote),
                    }
            })
    }
}

fn unique_quote(body: &str, quote: &str) -> bool {
    !quote.trim().is_empty()
        && body
            .find(quote)
            .is_some_and(|first| body.rfind(quote) == Some(first))
}

impl Record {
    pub(super) fn project_locator(&self, id: &str) -> Option<&str> {
        self.materials
            .iter()
            .find(|m| m.id == id && m.revision.is_some())
            .map(|m| m.locator.as_str())
    }
    pub(super) fn excerpts(&self) -> impl Iterator<Item = (&str, &str, &str, &str)> {
        self.materials
            .iter()
            .filter(|m| m.revision.is_none())
            .map(|m| {
                (
                    m.id.as_str(),
                    m.title.as_str(),
                    m.text.as_str(),
                    m.locator.as_str(),
                )
            })
    }
    fn cited(&self, c: &Citation) -> bool {
        self.materials
            .iter()
            .any(|m| m.id == c.id && m.locator == c.locator)
    }
    fn permitted(&self, s: &Suggestion) -> bool {
        if s.text.trim().is_empty() || s.text.len() > 50_000 {
            return false;
        }
        if s.target_id.is_empty() {
            return s.revision.is_empty()
                && s.quote.is_empty()
                && match s.kind.as_str() {
                    "investigate" => {
                        (1..=2).contains(&s.text.lines().filter(|q| !q.trim().is_empty()).count())
                    }
                    "remember" | "explore" | "cite" | "object" | "draft" => true,
                    _ => false,
                };
        }
        let Some(m) = self
            .materials
            .iter()
            .find(|m| m.id == s.target_id && m.revision.as_ref() == Some(&s.revision))
        else {
            return false;
        };
        let quoted = m
            .body
            .as_ref()
            .is_some_and(|body| unique_quote(body, &s.quote));
        match s.kind.as_str() {
            "correct" | "rewrite" => quoted && s.quote != s.text,
            "cite" => m.kind.as_deref() == Some("Reference") && m.locator == s.quote,
            "object" => m.kind.as_deref() == Some("Result") && quoted,
            _ => false,
        }
    }
    pub(super) fn accept(&mut self, attempt: &mut Attempt, doc: &Document) -> Result<(), String> {
        let value = attempt.response.take();
        let reply = value["answer"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.len() <= 100_000)
            .ok_or("No usable answer. Review the question before trying again.")?;
        attempt.response = Value::String(reply.to_owned());
        let label = |key: &str| {
            value[key]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 80 && !s.contains(['\n', '\r']))
                .map(str::to_owned)
        };
        self.title = label("title");
        self.topic = label("topic");
        for raw in value["citations"]
            .as_array()
            .into_iter()
            .flatten()
            .take(100)
        {
            if let Ok(c) = serde_json::from_value::<Citation>(raw.clone()) {
                if self.cited(&c) && !self.citations.contains(&c) {
                    self.citations.push(c)
                }
            }
        }
        for raw in value["suggestions"]
            .as_array()
            .into_iter()
            .flatten()
            .take(10)
        {
            if let Ok(s) = serde_json::from_value::<Suggestion>(raw.clone()) {
                if self.permitted(&s) && !self.suggestions.contains(&s) {
                    if !s.current(doc) {
                        attempt.note = "A proposal refers to an earlier revision. Inspect the recorded source before making a change.".into();
                    }
                    self.suggestions.push(s)
                }
            }
        }
        Ok(())
    }
    pub(super) fn deliver(
        &self,
        run: &Run,
        journal: &mut Journal,
        db: &Connection,
    ) -> Result<(), String> {
        let turn = journal
            .turns
            .iter()
            .find(|t| {
                t.runs.last() == Some(&run.id)
                    && Some(&t.id) == run.attempts[0].request.task_id.as_ref()
            })
            .ok_or("The original turn changed. This reply cannot replace another answer.")?;
        if run.state == "Completed" {
            let id = turn.id.clone();
            if let Some(title) = &self.title {
                if let Some(thread) = journal.threads.iter_mut().find(|d| d.id == turn.id) {
                    thread.title = title.clone();
                }
            }
            let parent = self
                .history
                .last()
                .filter(|_| self.comparison.is_none())
                .filter(|_| self.suggestions.iter().any(|s| s.kind == "explore"))
                .and_then(|id| journal.turns.iter().find(|t| t.id == *id))
                .and_then(|t| {
                    // A side discussion must return to the answer it quotes.
                    // Only use a completed exchange in the approved context.
                    let text = if let Some(external) = &t.external_answer {
                        external.clone()
                    } else {
                        let (prior, _) = read(db, t.runs.last()?).ok()?;
                        answer(t, &[prior])?.to_owned()
                    };
                    Some((t.id.clone(), text))
                });
            journal.organize(
                &id,
                self.topic.as_deref(),
                parent
                    .as_ref()
                    .map(|(id, text)| (id.as_str(), text.as_str())),
                run.attempts[0].request.item_id.as_deref().unwrap_or("root"),
            );
        }
        journal.revision += 1;
        journal.write(db)
    }
}

fn answer<'a>(turn: &'a Turn, history: &'a [Run]) -> Option<&'a str> {
    if let Some(external) = &turn.external_answer {
        return Some(external);
    }
    let id = turn.runs.last()?;
    let run = history
        .iter()
        .find(|r| &r.id == id && r.chat.is_some() && r.state == "Completed")?;
    run.attempts.first()?.response.as_str()
}

// Only question and answer text travel with history. Report prior attachments
// locally, including project sources, without appending them to the prompt.
fn earlier_sources<'a>(turn: &'a Turn, history: &'a [Run]) -> Vec<(&'a str, &'a str)> {
    if turn.external_answer.is_some() {
        return turn
            .excerpts
            .iter()
            .map(|e| (e.id.as_str(), e.title.as_str()))
            .collect();
    }
    turn.runs
        .last()
        .and_then(|id| history.iter().find(|r| &r.id == id))
        .and_then(|r| r.chat.as_ref())
        .into_iter()
        .flat_map(|chat| &chat.materials)
        .map(|m| (m.id.as_str(), m.title.as_str()))
        .collect()
}

pub(in crate::storage) fn check_parent(
    journal: &Journal,
    history: &[Run],
    fork: &conversation::Fork,
) -> Result<(), String> {
    if fork.quote.trim().is_empty()
        || !journal
            .turns
            .iter()
            .find(|t| t.id == fork.turn_id)
            .is_some_and(|t| answer(t, history).is_some_and(|s| fork.matches(t, s)))
    {
        return Err("Select a passage from the original answer.".into());
    }
    Ok(())
}

impl ChatRequest {
    fn check(&self, journal: &Journal, history: &[Run]) -> Result<(), String> {
        if self.input.external_answer.is_some() || self.input.imported.is_some() {
            return Err("Pasted answers are saved locally.".into());
        }
        if let Some(previous) = &self.retry_run {
            if self.input.thread_id.is_none()
                || !journal.saved(&self.input)?
                || !journal
                    .turns
                    .iter()
                    .any(|t| t.id == self.input.id && t.runs.last() == Some(previous))
                || !history.iter().any(|r| {
                    &r.id == previous
                        && r.chat.as_ref().is_some_and(|c| c.comparison.is_none())
                        && matches!(r.state.as_str(), "Failed" | "Stopped" | "Interrupted")
                })
            {
                return Err("Only the most recent unfinished attempt can be retried.".into());
            }
        } else {
            if journal.saved(&self.input)? {
                return Err("This question was already saved. Reopen its discussion.".into());
            }
            let mut check = journal.clone();
            check.append(&self.input)?;
            if let Some(f) = &self.input.fork {
                check_parent(journal, history, f)?;
            }
        }
        Ok(())
    }

    fn destination(
        &self,
        store: &Storage,
        model: &str,
        inherit: bool,
    ) -> Result<Destination, String> {
        let defaults = store.roles(self.input.project_id.as_deref().unwrap_or_default())?;
        if inherit && (model.is_empty() || defaults.pick("investigation", "").0 != model) {
            return Err(
                "Your default destination changed. Review the model before sending.".into(),
            );
        }
        let resolved = if model == "Sim Analyst" {
            None
        } else {
            providers::conversation_model(model, &store.provider_list()?)?
                .map(|m| (m.id.clone(), m.capacity))
        };
        let capacity = resolved.as_ref().and_then(|(_, n)| *n);
        // One UTF-8 byte per token is deliberately conservative. Reserve room for
        // the adapter response schema and answer. The adapter has its own byte cap.
        let limit = capacity.map_or(500_000, |n| {
            n.saturating_sub(4096.min(n / 2)).min(500_000) as usize
        });
        let mut settings = Settings::initial(&WorkScope::Context {
            item_id: "root".into(),
            task_id: None,
        });
        settings.model = model.to_owned();
        settings.inherit_model = inherit;
        let session = defaults.session(&settings);
        Ok(Destination {
            settings,
            session,
            limit,
            resolved,
        })
    }

    fn build(
        &self,
        store: &Storage,
        project: Option<&Project>,
        history: &[Run],
    ) -> Result<ChatPreview, String> {
        self.check(project.map_or(&Journal::default(), |p| &p.journal), history)?;
        self.render(store, project, history)
    }

    fn render(
        &self,
        store: &Storage,
        project: Option<&Project>,
        history: &[Run],
    ) -> Result<ChatPreview, String> {
        let empty = Journal::default();
        let journal = project.map_or(&empty, |p| &p.journal);
        let doc = project.map(|p| &p.document);
        let destination = self.destination(store, &self.model, self.inherit)?;
        let limit = destination.limit;
        let owner = if let Some(section) = &self.section {
            doc.and_then(|d| find(d, section))
                .filter(|i| i.kind == "Section")
                .ok_or("The destination section changed.")?
                .id
                .clone()
        } else {
            doc.map_or("root", |d| &d.root().id).to_owned()
        };
        let (path, forks) = journal.path(&self.input)?;
        let mut record = Record::default();
        let mut omissions = vec![];
        let include = |id: &String| !self.only_question && !self.excluded.contains(id);
        let excluded_reason = || {
            if self.only_question {
                OmissionReason::QuestionOnly
            } else {
                OmissionReason::Excluded
            }
        };
        for binding in self.files.iter().filter(|b| include(&b.id)) {
            let excerpt = self
                .input
                .excerpts
                .iter()
                .find(|e| e.id == binding.id)
                .ok_or("Missing selected file excerpt.")?;
            store.check_selection(binding, excerpt)?;
        }
        for binding in self.pdfs.iter().filter(|b| include(&b.id)) {
            let excerpt = self
                .input
                .excerpts
                .iter()
                .find(|e| e.id == binding.id)
                .ok_or("Missing selected PDF passage.")?;
            store.check_pdf_passage(binding, excerpt)?;
        }
        if !self.only_question {
            if let Some(root) = doc
                .map(Document::root)
                .filter(|i| include(&i.id) && !i.guidance.trim().is_empty())
            {
                record.guidance.push(root.guidance.clone());
            }
            for note in &journal.organization.notes {
                if include(&note.id)
                    && (note.scope == "project"
                        || note.scope == "branch" && path.iter().any(|t| t.id == note.turn_id))
                {
                    record.guidance.push(note.text.clone());
                }
            }
            for fork in &forks {
                if include(&fork.turn_id) {
                    let quote = &fork.quote;
                    let guidance = match &fork.alternative {
                        Some(premise) => format!(
                            "Only in this branch, replace the premise [{quote}] with [{premise}]. Keep all other assumptions unchanged."
                        ),
                        None => format!("Explore this quoted passage from the parent discussion. [{quote}]"),
                    };
                    record.guidance.push(guidance);
                }
            }
            for id in &self.project_sources {
                if !include(id) {
                    continue;
                }
                let item = doc
                    .and_then(|d| find(d, id))
                    .ok_or("A selected project source is missing. Review the selection.")?;
                let locator = item
                    .extra
                    .get("locator")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                record.materials.push(Material {
                    id: id.clone(),
                    kind: Some(item.kind.clone()),
                    revision: Some(item.updated.clone()),
                    title: item.title.clone(),
                    text: context::item_text(item),
                    locator: locator.into(),
                    body: Some(item.summary.clone()),
                });
            }
        }
        for e in &self.input.excerpts {
            if include(&e.id) {
                record.materials.push(e.into())
            } else {
                omissions.push(Omission {
                    id: e.id.clone(),
                    kind: OmittedKind::Excerpt,
                    reason: excluded_reason(),
                    title: None,
                    bytes: Some(source_text(&e.id, &e.title, &e.locator, None, &e.text).len()),
                    remaining: None,
                    attempt: None,
                })
            }
        }
        let mut ids = HashSet::new();
        if record.materials.iter().any(|m| !ids.insert(&m.id)) {
            return Err("Select each source only once.".into());
        }
        let mut text = format!("{RULES}\n\n");
        for s in &record.guidance {
            text.push_str(&format!("Researcher guidance\n{s}\n\n"))
        }
        for m in &record.materials {
            text.push_str(&source_text(
                &m.id,
                &m.title,
                &m.locator,
                m.revision.as_deref(),
                &m.text,
            ));
        }
        let tail = format!("Current question\n{}", self.input.question);
        let mut used = text.len() + tail.len();
        if used > limit {
            return Err(format!("The selected material needs {used} bytes. This destination allows {limit} bytes for the request. Shorten the question, remove material or choose another model."));
        }
        let mut recent = vec![];
        let mut earlier = vec![];
        // Current selections and explicit exclusions already have a row.
        let mut accounted: HashSet<_> = self.input.excerpts.iter().map(|e| e.id.as_str()).collect();
        accounted.extend(record.materials.iter().map(|m| m.id.as_str()));
        let mut full = false;
        {
            for t in path.into_iter().rev() {
                let remaining = limit - used;
                let omit = |reason, bytes| Omission {
                    id: t.id.clone(),
                    kind: OmittedKind::Exchange,
                    reason,
                    title: None,
                    bytes,
                    remaining: Some(remaining),
                    attempt: t.runs.last().cloned(),
                };
                let Some(reply) = answer(t, history) else {
                    let reason = if !include(&t.id) {
                        excluded_reason()
                    } else if t.runs.last().is_some_and(|id| {
                        history
                            .iter()
                            .any(|r| &r.id == id && r.state != "Completed")
                    }) {
                        OmissionReason::UnfinishedReply
                    } else {
                        OmissionReason::MissingReply
                    };
                    omissions.push(omit(reason, None));
                    continue;
                };
                let origin = if t.external_answer.is_some() {
                    "Externally supplied answer"
                } else {
                    "Earlier answer"
                };
                let pair = [
                    "Earlier question\n",
                    &t.question,
                    "\n",
                    origin,
                    "\n",
                    reply,
                    "\n\n",
                ];
                let bytes: usize = pair.iter().map(|s| s.len()).sum();
                if !include(&t.id) {
                    omissions.push(omit(excluded_reason(), Some(bytes)));
                    continue;
                }
                if full {
                    omissions.push(omit(OmissionReason::AfterLimit, Some(bytes)));
                    continue;
                }
                if bytes > remaining {
                    full = true;
                    omissions.push(omit(OmissionReason::DoesNotFit, Some(bytes)));
                    continue;
                }
                used += bytes;
                recent.push(pair.concat());
                record.history.push(t.id.clone());
                for (id, title) in earlier_sources(t, history) {
                    if accounted.insert(id) {
                        earlier.push(Omission {
                            id: id.into(),
                            kind: OmittedKind::EarlierSource,
                            reason: OmissionReason::NotReattached,
                            title: Some(title.into()),
                            bytes: None,
                            remaining: None,
                            attempt: None,
                        });
                    }
                }
            }
        }
        record.history.reverse();
        omissions.extend(earlier);
        let omitted = omissions.iter().map(|o| o.id.clone()).collect();
        record.omissions = Some(omissions);
        for pair in recent.iter().rev() {
            text.push_str(pair)
        }
        text.push_str(&tail);
        let digest = backup::checksum(
            json!([
                INSTRUCTION,
                self,
                &owner,
                &forks,
                &text,
                &record,
                &destination
            ])
            .to_string()
            .as_bytes(),
        );
        Ok(ChatPreview {
            digest,
            text,
            limit,
            record,
            omitted,
            settings: destination.settings,
            session: destination.session,
            owner,
        })
    }
}

impl ChatPreview {
    fn approved(self, input: &Submission, expected: &str) -> Result<Run, String> {
        if self.digest != expected {
            return Err("The request, sources or destination changed. Compare the updated preview and press Send again.".into());
        }
        let mut sources = vec![context::Source {
            id: self.owner.clone(),
            revision: INSTRUCTION.into(),
        }];
        let mut evidence_ids = vec![];
        let mut evidence_excerpts = vec![];
        for m in &self.record.materials {
            if let Some(revision) = &m.revision {
                sources.push(context::Source {
                    id: m.id.clone(),
                    revision: revision.clone(),
                });
                evidence_ids.push(m.id.clone());
                evidence_excerpts.push(m.text.clone());
            }
        }
        let request = Message {
            role: "conversation".into(),
            item_id: Some(self.owner),
            task_id: Some(input.id.clone()),
            text: self.text,
            sources,
            evidence_ids,
            evidence_excerpts,
        };
        let attempt = Attempt {
            launched_at: None,
            request,
            title: input.question.trim().chars().take(80).collect(),
            depth: None,
            model: self.settings.model.clone(),
            state: "Working".into(),
            response: Value::Null,
            note: String::new(),
            usage: None,
            finding_id: None,
        };
        Ok(Run {
            id: uid(),
            project_id: input.project_id.as_ref().unwrap_or(&input.id).clone(),
            delegated_from: None,
            chat: Some(self.record),
            started: now(),
            state: "Working".into(),
            skill: INSTRUCTION.into(),
            digest: self.digest,
            settings: self.settings,
            calls: 1,
            attempts: vec![attempt],
            session: self.session,
            writes: HashMap::new(),
        })
    }
}

impl Storage {
    pub fn preview_turn(&self, request: ChatRequest) -> Result<ChatPreview, String> {
        self.inspect_chat(request.input.project_id.as_deref(), |project, history| {
            request.build(self, project, history)
        })
    }

    fn inspect_chat<T>(
        &self,
        id: Option<&str>,
        inspect: impl FnOnce(Option<&Project>, &[Run]) -> Result<T, String>,
    ) -> Result<T, String> {
        let Some(id) = id else {
            return inspect(None, &[]);
        };
        let location = lookup(&self.registry()?, id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let tx = db.transaction().map_err(error)?;
        let p = read_project(&tx, location)?;
        let history = read_history(&tx, id, None)?;
        inspect(Some(&p), &history)
    }

    pub fn send_turn(&self, request: ChatRequest, digest: String) -> Result<Progress, String> {
        self.start_turn(
            &request.input,
            request.retry_run.is_some(),
            |project, history| {
                request
                    .build(self, project, history)?
                    .approved(&request.input, &digest)
            },
        )
    }

    // Validate against the same snapshot that receives the new question and run.
    // The active-work lock covers both the durable write and the single launch.
    fn start_turn(
        &self,
        input: &Submission,
        retry: bool,
        approve: impl FnOnce(Option<&Project>, &[Run]) -> Result<Run, String>,
    ) -> Result<Progress, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Cannot check active work.")?;
        if active.is_some() || self.generating()? {
            return Err("Another run is active.".into());
        }
        let (project, run) = if let Some(id) = &input.project_id {
            self.transaction(id.clone(), |db, p| {
                let history = read_history(db, id, None)?;
                let run = approve(Some(p), &history)?;
                if !retry {
                    p.journal.append(input)?
                } else {
                    p.journal.revision += 1;
                }
                let turn = p
                    .journal
                    .turns
                    .iter_mut()
                    .find(|t| t.id == input.id)
                    .ok_or("Missing question.")?;
                turn.runs.push(run.id.clone());
                p.journal.write(db)?;
                db.execute_batch(SCHEMA).map_err(error)?;
                save(db, &run, &Value::Null)?;
                Ok((run, false))
            })?
        } else {
            if self.previous_start(input)?.is_some() {
                return Err("This question was already saved. Reopen its discussion.".into());
            }
            let mut journal = Journal::default();
            let run = approve(None, &[])?;
            journal.append(input)?;
            journal.turns[0].runs.push(run.id.clone());
            (self.install_conversation(journal, vec![run.clone()])?, run)
        };
        *active = Some(Active::launch(&run));
        Ok(Progress { run, project })
    }
}

pub(in crate::storage) fn branch_dismissal(
    db: &Connection,
    run_id: &str,
) -> Result<conversation::Decision, String> {
    let (run, _) = read(db, run_id)?;
    let index = run
        .chat
        .as_ref()
        .filter(|_| run.state == "Completed")
        .and_then(|c| c.suggestions.iter().position(|s| s.kind == "explore"))
        .ok_or("The original proposal to branch is unavailable.")?;
    Ok(conversation::Decision {
        run_id: run_id.into(),
        index,
        accepted: false,
        created: now(),
    })
}

pub(in crate::storage) fn check_decision(
    db: &Connection,
    d: &conversation::Decision,
    doc: &Document,
) -> Result<(), String> {
    let (run, _) = read(db, &d.run_id)?;
    let record = run
        .chat
        .as_ref()
        .filter(|_| run.state == "Completed" && run.project_id == doc.id)
        .ok_or("Missing original answer.")?;
    let s = record
        .suggestions
        .get(d.index)
        .filter(|s| record.permitted(s))
        .ok_or("Invalid suggestion.")?;
    if d.accepted && !s.current(doc) {
        return Err("The project text changed. Review the current wording before editing.".into());
    }
    Ok(())
}

pub(in crate::storage) fn validate_origins(
    journal: &Journal,
    history: &[Run],
) -> Result<(), String> {
    let invalid = "Invalid conversation history. Check the original request and answer links.";
    for d in &journal.decisions {
        if !history.iter().any(|r| {
            r.id == d.run_id
                && r.chat
                    .as_ref()
                    .is_some_and(|c| c.suggestions.get(d.index).is_some())
        }) {
            return Err(invalid.into());
        }
    }
    let mut ids = HashSet::new();
    for thread in &journal.threads {
        if let Some(parent) = &thread.fork {
            check_parent(journal, history, parent)?;
        }
    }
    for (index, turn) in journal.turns.iter().enumerate() {
        if turn.runs.is_empty() {
            continue;
        }
        let (path, _) = journal.ancestry(Some(&turn.thread_id), None, index)?;
        for id in &turn.runs {
            let run = history.iter().find(|r| &r.id == id).ok_or(invalid)?;
            let record = run.chat.as_ref().ok_or(invalid)?;
            if let Some(link) = &record.comparison {
                if !link.valid(run, turn, &journal.turns[..index], history) {
                    return Err(invalid.into());
                }
            }
            let [a] = run.attempts.as_slice() else {
                return Err(invalid.into());
            };
            let mut earlier = path.iter();
            let mut selected = HashSet::new();
            if let Some(omissions) = &record.omissions {
                let mut sources = None;
                for o in omissions {
                    if (o.kind == OmittedKind::EarlierSource)
                        != (o.reason == OmissionReason::NotReattached)
                        || (o.kind == OmittedKind::EarlierSource) != o.title.is_some()
                    {
                        return Err(invalid.into());
                    }
                    let valid = match o.kind {
                        OmittedKind::EarlierSource => {
                            let included = sources.get_or_insert_with(|| {
                                path.iter()
                                    .filter(|t| record.history.contains(&t.id))
                                    .flat_map(|t| earlier_sources(t, history))
                                    .collect::<HashSet<_>>()
                            });
                            included
                                .contains(&(o.id.as_str(), o.title.as_deref().unwrap_or_default()))
                                && !record.materials.iter().any(|m| m.id == o.id)
                                && !turn.excerpts.iter().any(|e| e.id == o.id)
                                && o.attempt.is_none()
                                && o.remaining.is_none()
                                && o.bytes.is_none()
                        }
                        OmittedKind::Excerpt => {
                            turn.excerpts.iter().any(|e| e.id == o.id)
                                && !record
                                    .materials
                                    .iter()
                                    .any(|m| m.revision.is_none() && m.id == o.id)
                                && o.attempt.is_none()
                                && o.remaining.is_none()
                        }
                        OmittedKind::Exchange => {
                            path.iter().any(|t| {
                                t.id == o.id
                                    && o.attempt.as_ref().is_none_or(|run| t.runs.contains(run))
                            }) && !record.history.contains(&o.id)
                                && o.remaining.is_some_and(|n| n <= 500_000)
                        }
                    };
                    if !valid {
                        return Err(invalid.into());
                    }
                }
            }
            let mut sources = a.request.sources.iter();
            let root = sources.next().ok_or(invalid)?;
            if a.request.item_id.as_ref() != Some(&root.id) || root.revision != INSTRUCTION {
                return Err(invalid.into());
            }
            let mut project_sources = a
                .request
                .evidence_ids
                .iter()
                .zip(&a.request.evidence_excerpts);
            for m in &record.materials {
                if !selected.insert(&m.id) {
                    return Err(invalid.into());
                }
                if let Some(revision) = &m.revision {
                    let source = sources.next().ok_or(invalid)?;
                    if project_sources.next() != Some((&m.id, &m.text))
                        || source.id != m.id
                        || &source.revision != revision
                    {
                        return Err(invalid.into());
                    }
                }
            }
            if !ids.insert(id)
                || run.delegated_from.is_some()
                || run.calls != 1
                || a.request.role != "conversation"
                || a.request.task_id.as_ref() != Some(&turn.id)
                || !a
                    .request
                    .text
                    .ends_with(&format!("Current question\n{}", turn.question))
                || run.settings.model != a.model
                || !matches!(
                    run.state.as_str(),
                    "Stopped" | "Failed" | "Interrupted" | "Completed"
                )
                || (run.state == "Completed"
                    && (turn.runs.last() != Some(id)
                        || a.state != "Completed"
                        || a.response.as_str().is_none_or(|s| s.trim().is_empty())))
                || sources.next().is_some()
                || project_sources.next().is_some()
                || a.request.evidence_ids.len() != a.request.evidence_excerpts.len()
                || record
                    .history
                    .iter()
                    .any(|id| !earlier.any(|t| &t.id == id && answer(t, history).is_some()))
                || record.citations.iter().any(|c| !record.cited(c))
                || record.suggestions.iter().any(|s| !record.permitted(s))
                || record.materials.iter().any(|m| {
                    m.revision.is_none()
                        && !turn.excerpts.iter().any(|e| {
                            e.id == m.id
                                && e.text == m.text
                                && e.title == m.title
                                && e.locator == m.locator
                        })
                })
            {
                return Err(invalid.into());
            }
        }
    }
    if history.iter().any(|r| {
        (r.chat.is_some() || r.attempts.iter().any(|a| a.request.role == "conversation"))
            && !ids.contains(&r.id)
    }) {
        return Err(invalid.into());
    }
    Ok(())
}
