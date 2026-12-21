//! Compare the evidence in a completed answer's request, independently of
//! what is marked or selected for a future batch.
use super::*;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceReview {
    // Populated only for the explicit comparison. Never part of reminder
    // identities, promotion approval or the scientific document.
    #[serde(skip_serializing_if = "Option::is_none")]
    inspection: Option<Value>,
    pub(super) blocked: Option<String>,
    pub(super) digest: Option<String>,
    changes: Vec<Change>,
    // Runs saved before excerpts were recorded can only show the whole request.
    original_request: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Change {
    // Presentation metadata stays outside the approval digest and reminder IDs.
    #[serde(skip)]
    source_id: String,
    #[serde(skip)]
    excerpt_lines: Option<(usize, usize)>,
    name: String,
    item_id: Option<String>,
    recorded: Option<String>,
    current: Option<String>,
    current_revision: Option<String>,
}

impl Attempt {
    pub(super) fn compare_evidence(
        &self,
        doc: &Document,
        run_id: &str,
        chat: Option<&chat::Record>,
    ) -> Result<EvidenceReview, String> {
        let request = &self.request;
        let unavailable =
            "The original evidence record is incomplete. Inspect the saved request in Runs.";
        let target = request.item_id.as_deref().ok_or(unavailable)?;
        let task = request.task_id.as_deref().ok_or(unavailable)?;
        // Sources are ordered as ancestors, task owner, selected items, links.
        // Old messages have the same ordering but no per-source text.
        let owner = request
            .sources
            .iter()
            .position(|s| s.id == target)
            .ok_or(unavailable)?;
        let inputs = &request.sources[owner + 1..];
        let legacy = request.evidence_excerpts.is_empty();
        if inputs.len() < request.evidence_ids.len()
            || (!legacy && request.evidence_excerpts.len() != inputs.len())
        {
            return Err(unavailable.into());
        }

        let items: HashMap<_, _> = doc.items.iter().map(|i| (i.id.as_str(), i)).collect();
        let links: HashMap<_, _> = doc.links.iter().map(|l| (l.id.as_str(), l)).collect();
        let mut blocked = None;
        if chat.is_some() && !items.contains_key(target) {
            blocked = Some(
                "The destination section is missing. This answer remains in the conversation."
                    .into(),
            );
        } else if chat.is_none()
            && !items
                .get(target)
                .is_some_and(|item| item.tasks.iter().any(|t| t.id == task))
        {
            blocked = Some("The original task is missing. The answer remains in Runs.".into());
        }
        let mut changes = vec![];
        if let Some(record) = chat {
            for (id, title, body, locator) in record.excerpts() {
                if let Some(source) = doc.items.iter().find(|i| {
                    i.extra
                        .get("excerptOrigin")
                        .is_some_and(|o| o["turnId"] == task && o["excerptId"] == id)
                }) {
                    let current = source
                        .extra
                        .get("locator")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    if body != source.summary || locator != current || title != source.title {
                        changes.push(Change {
                            source_id: source.id.clone(),
                            excerpt_lines: Some((
                                format!("{title} · {locator}").split('\n').count(),
                                format!("{} · {current}", source.title).split('\n').count(),
                            )),
                            name: source.title.clone(),
                            item_id: Some(source.id.clone()),
                            recorded: Some(format!("{title} · {locator}\n{body}")),
                            current: Some(format!(
                                "{} · {current}\n{}",
                                source.title, source.summary
                            )),
                            current_revision: Some(source.updated.clone()),
                        });
                    }
                }
            }
        }
        for (index, source) in inputs.iter().enumerate() {
            let recorded = request.evidence_excerpts.get(index);
            let id = source.id.as_str();
            let change = if let Some(expected) = request.evidence_ids.get(index) {
                if expected != id {
                    return Err(unavailable.into());
                }
                let item = items.get(id);
                let mut current = item.map(|i| context::item_text(i));
                let mut recorded_text = recorded.cloned();
                // A timestamp also changes for comments, task status and run
                // bookkeeping. Prefer the actual text that reached the worker.
                if let Some(item) = item {
                    if let Some(chat) = chat {
                        let before = chat.project_locator(id).ok_or(unavailable)?;
                        let now = item
                            .extra
                            .get("locator")
                            .and_then(Value::as_str)
                            .unwrap_or_default();
                        if item.updated == source.revision
                            && before == now
                            && recorded == current.as_ref()
                        {
                            continue;
                        }
                        let display = |revision: &str, locator: &str, text: &str| {
                            format!("Revision {revision} · {locator}\n{text}")
                        };
                        recorded_text = recorded.map(|s| display(&source.revision, before, s));
                        current = current.map(|s| display(&item.updated, now, &s));
                    } else if recorded.map_or(item.updated == source.revision, |old| {
                        Some(old) == current.as_ref()
                    }) {
                        continue;
                    }
                } else {
                    blocked = Some(
                        "A selected evidence item is missing. The answer remains in Runs.".into(),
                    );
                }
                Change {
                    source_id: id.into(),
                    excerpt_lines: None,
                    name: item
                        .map(|i| i.title.clone())
                        .or_else(|| recorded.and_then(|t| t.lines().next()).map(String::from))
                        .unwrap_or_else(|| format!("Missing item · {id}")),
                    item_id: item.map(|i| i.id.clone()),
                    recorded: recorded_text,
                    current,
                    current_revision: item.map(|i| i.updated.clone()),
                }
            } else {
                let link = links.get(id);
                let revision = link.map(|l| context::link_revision(l));
                if revision.as_ref() == Some(&source.revision) {
                    continue;
                }
                let current = link
                    .map(|l| context::link_text(l, items[l.from.as_str()], items[l.to.as_str()]));
                let name = current
                    .as_ref()
                    .or(recorded)
                    .and_then(|t| t.lines().next())
                    .unwrap_or("Removed relationship");
                Change {
                    source_id: id.into(),
                    excerpt_lines: None,
                    name: name.into(),
                    item_id: None,
                    recorded: recorded.cloned(),
                    current,
                    current_revision: revision,
                }
            };
            changes.push(change);
        }
        // Confirm only this worker's comparison. An unrelated project edit
        // does not invalidate it. Recompute under the promotion write lock.
        let digest = (!changes.is_empty()).then(|| {
            backup::checksum(
                &serde_json::to_vec(&(&doc.id, run_id, request, &self.response, &changes)).unwrap(),
            )
        });
        Ok(EvidenceReview {
            inspection: None,
            blocked,
            digest,
            original_request: (legacy && !changes.is_empty()).then(|| request.text.clone()),
            changes,
        })
    }
}

impl Storage {
    pub fn compare_evidence(
        &self,
        id: String,
        run_id: String,
        task_id: String,
        finding_id: Option<String>,
    ) -> Result<EvidenceReview, String> {
        let location = lookup(&self.registry()?, &id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let tx = db.transaction().map_err(error)?;
        let project = read_project(&tx, location)?;
        let missing =
            "The original request is unavailable in this project. JSON exports omit run history.";
        if !tx.table_exists(None, "work_runs").map_err(error)? {
            return Err(missing.into());
        }
        let (run, _) = read(&tx, &run_id)?;
        if run.project_id != id || run.id != run_id {
            return Err(missing.into());
        }
        let attempt = &run.attempts[run.completed_answer(&task_id).ok_or(missing)?];
        if finding_id.is_some() && finding_id != attempt.finding_id {
            return Err(missing.into());
        }
        let mut review = attempt.compare_evidence(&project.document, &run_id, run.chat.as_ref())?;
        if !review.changes.is_empty() {
            let revisions: HashMap<_, _> = attempt
                .request
                .sources
                .iter()
                .map(|s| (&s.id, &s.revision))
                .collect();
            let answer = attempt
                .response
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| attempt.response.to_string());
            let inputs: Vec<_> = review
                .changes
                .iter()
                .map(|c| json!({"id": c.source_id, "excerptLines": c.excerpt_lines}))
                .collect();
            review.inspection = Some(json!({
                "title": attempt.title, "request": attempt.request.text, "answer": answer,
                "revisions": revisions, "inputs": inputs
            }));
        }
        Ok(review)
    }
}

impl Storage {
    // One consistent read for the inbox, without serializing full worker
    // requests or the contents of the changed sources a second time.
    pub fn reminders(&self, id: String) -> Result<Vec<Value>, String> {
        let location = lookup(&self.registry()?, &id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let tx = db.transaction().map_err(error)?;
        let p = read_project(&tx, location)?;
        let mut entries = vec![];
        for run in read_history(&tx, &id, None)? {
            if !run.is_batch() {
                continue;
            }
            for a in &run.attempts {
                let Some(task) = a.request.task_id.as_deref() else {
                    continue;
                };
                if run.completed_answer(task).is_none() {
                    continue;
                }
                let Ok(review) = a.compare_evidence(&p.document, &run.id, None) else {
                    continue;
                };
                if review.changes.is_empty() && review.blocked.is_none() {
                    continue;
                }
                let digest = backup::checksum(
                    serde_json::to_string(&(&run.id, task, &review.changes, &review.blocked))
                        .unwrap()
                        .as_bytes(),
                );
                let changes: Vec<String> = review
                    .changes
                    .into_iter()
                    .map(|c| c.name)
                    .chain(review.blocked)
                    .collect();
                entries.push(json!({
                    "run": run.id, "started": run.started, "task": task,
                    "itemId": a.request.item_id, "finding": a.finding_id,
                    "title": a.title, "changes": changes, "digest": digest
                }));
            }
        }
        Ok(entries)
    }
}
