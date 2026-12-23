//! Private conversations travel in backups but never in the exportable Document.
//! Only the native submission path can append a turn or attach a run to it.
use super::*;
use records::now;
use serde::Deserialize;
use std::collections::HashSet;
mod organization;
pub(super) use organization::{Fork, Organization};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Excerpt {
    pub id: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub locator: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Turn {
    pub id: String,
    pub thread_id: String,
    pub created: String,
    pub question: String,
    pub excerpts: Vec<Excerpt>,
    pub external_answer: Option<String>,
    #[serde(default)]
    pub imported: Option<String>,
    pub runs: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Thread {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub automatic: bool,
    #[serde(default)]
    pub fork: Option<Fork>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Journal {
    pub revision: u64,
    pub threads: Vec<Thread>,
    pub turns: Vec<Turn>,
    #[serde(default)]
    pub decisions: Vec<Decision>,
    #[serde(default)]
    pub organization: Organization,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Decision {
    pub run_id: String,
    pub index: usize,
    pub accepted: bool,
    #[serde(default)]
    pub created: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConversationEdit {
    id: String,
    revision: i64,
    journal_revision: u64,
    document: Option<Document>,
    decision: Option<Decision>,
    organization: Option<Organization>,
    #[serde(default)]
    watch: Vec<selections::Binding>,
    rejoin: Option<String>,
}

// These fields also cross the JSON import boundary. Keep IDs opaque when the
// private origin is unavailable and reject malformed shape before rendering.
pub(super) fn validate_item(item: &records::Item) -> Result<(), String> {
    let invalid = "Invalid conversation origin on a saved item.";
    if let Some(value) = item.extra.get("passages") {
        let mut ids = HashSet::new();
        for p in value.as_array().ok_or(invalid)? {
            let id = p["id"].as_str().ok_or(invalid)?;
            if !valid_id(id)
                || !ids.insert(id)
                || !p["turnId"].as_str().is_some_and(valid_id)
                || p.get("runId")
                    .is_some_and(|v| !v.as_str().is_some_and(valid_id))
                || p["quote"].as_str().is_none_or(|s| s.trim().is_empty())
                || !p["created"].is_string()
                || !p["dependencies"]
                    .as_array()
                    .is_some_and(|d| d.iter().all(|i| i.is_string()))
            {
                return Err(invalid.into());
            }
        }
    }
    if item.extra.get("excerptOrigin").is_some_and(|e| {
        !e["turnId"].as_str().is_some_and(valid_id)
            || !e["excerptId"].as_str().is_some_and(valid_id)
    }) || item.extra.get("locator").is_some_and(|v| !v.is_string())
    {
        return Err(invalid.into());
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Submission {
    pub id: String,
    pub project_id: Option<String>,
    pub thread_id: Option<String>,
    pub fork: Option<Fork>,
    pub question: String,
    #[serde(default)]
    pub excerpts: Vec<Excerpt>,
    pub external_answer: Option<String>,
    pub imported: Option<String>,
}

fn error(e: rusqlite::Error) -> String {
    format!("Could not access the saved conversation. {e}")
}

fn valid_id(id: &str) -> bool {
    Uuid::try_parse(id).is_ok_and(|v| v.to_string() == id && !v.is_nil())
}

fn check_input(question: &str, excerpts: &[Excerpt], answer: Option<&str>) -> Result<(), String> {
    if question.trim().is_empty() || question.len() > 500_000 {
        return Err("Enter a question up to 500 KB.".into());
    }
    let mut ids = HashSet::new();
    if excerpts.len() > 100
        || excerpts.iter().any(|e| {
            !valid_id(&e.id)
                || !ids.insert(&e.id)
                || e.title.trim().is_empty()
                || e.title.len() > 1000
                || e.locator.len() > 2000
                || e.text.trim().is_empty()
                || e.text.len() > 500_000
        })
    {
        return Err(
            "Check each excerpt has a name and up to 500 KB of text. Keep up to 100 excerpts."
                .into(),
        );
    }
    if answer.is_some_and(|s| s.trim().is_empty() || s.len() > 500_000) {
        return Err("Paste an answer up to 500 KB.".into());
    }
    Ok(())
}

impl Journal {
    // The local switcher may show a discussion name. Keep the underlying
    // project title neutral until the researcher explicitly renames it.
    pub(super) fn display_title(&self, doc: &Document) -> String {
        if let Some(first) = self.turns.first() {
            if doc.title == format!("Research · {}", &first.id[..8]) {
                if let Some(thread) = self.threads.iter().find(|t| t.id == first.thread_id) {
                    return thread.title.clone();
                }
            }
        }
        doc.title.clone()
    }
    pub(super) fn read(db: &Connection) -> Result<Self, String> {
        if !db.table_exists(None, "conversations").map_err(error)? {
            return Ok(Self::default());
        }
        let text: String = db
            .query_row(
                "SELECT record FROM conversations WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .map_err(error)?;
        let journal: Self =
            serde_json::from_str(&text).map_err(|e| format!("Invalid conversation record. {e}"))?;
        journal.validate()?;
        Ok(journal)
    }

    fn validate(&self) -> Result<(), String> {
        let mut threads = HashSet::new();
        let mut turns = HashSet::new();
        let mut runs = HashSet::new();
        for t in &self.threads {
            if !valid_id(&t.id) || !threads.insert(&t.id) || t.title.trim().is_empty() {
                return Err("Invalid discussion identity.".into());
            }
        }
        for t in &self.turns {
            check_input(&t.question, &t.excerpts, t.external_answer.as_deref())?;
            if !valid_id(&t.id)
                || !turns.insert(&t.id)
                || !threads.contains(&t.thread_id)
                || (t.external_answer.is_some() && !t.runs.is_empty())
                || t.imported.as_ref().is_some_and(|kind| {
                    !matches!(kind.as_str(), "handoff" | "transcript")
                        || t.external_answer.is_some()
                        || !t.runs.is_empty()
                        || t.excerpts.is_empty()
                })
                || t.runs.iter().any(|r| !valid_id(r) || !runs.insert(r))
            {
                return Err("Invalid conversation turn or origin.".into());
            }
        }
        let mut decisions = HashSet::new();
        self.check_organization()?;
        for d in &self.decisions {
            if !runs.contains(&d.run_id) || !decisions.insert((&d.run_id, d.index)) {
                return Err("Invalid or duplicate suggestion decision.".into());
            }
        }
        Ok(())
    }

    pub(super) fn write(&self, db: &Connection) -> Result<(), String> {
        // After deleting the last discussion, persist the empty journal and
        // its new revision so a stale writer cannot resurrect old questions.
        if self.turns.is_empty() && self.revision == 0 {
            return Ok(());
        }
        self.validate()?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS conversations (
            singleton INTEGER PRIMARY KEY CHECK (singleton=1), record TEXT NOT NULL
        ) STRICT;",
        )
        .map_err(error)?;
        db.execute("INSERT INTO conversations VALUES (1,?1) ON CONFLICT(singleton) DO UPDATE SET record=excluded.record",
            [serde_json::to_string(self).map_err(|e| e.to_string())?]).map_err(error)?;
        Ok(())
    }

    pub(super) fn append(&mut self, input: &Submission) -> Result<(), String> {
        if let Some(f) = &input.fork {
            if input.thread_id.is_some() || !self.turns.iter().any(|t| t.id == f.turn_id) {
                return Err("Choose a parent answer in this project.".into());
            }
        }
        check_input(
            &input.question,
            &input.excerpts,
            input.external_answer.as_deref(),
        )?;
        if !valid_id(&input.id) {
            return Err("Invalid submission identifier.".into());
        }
        let thread_id = match &input.thread_id {
            Some(id) if self.threads.iter().any(|t| t.id == *id) => id.clone(),
            Some(_) => return Err("This discussion is unavailable in this project.".into()),
            None => {
                let title = input
                    .question
                    .trim()
                    .lines()
                    .next()
                    .unwrap()
                    .chars()
                    .take(80)
                    .collect();
                self.threads.push(Thread {
                    id: input.id.clone(),
                    title,
                    automatic: false,
                    fork: input.fork.clone(),
                });
                input.id.clone()
            }
        };
        self.turns.push(Turn {
            id: input.id.clone(),
            thread_id,
            created: now(),
            question: input.question.clone(),
            excerpts: input.excerpts.clone(),
            external_answer: input.external_answer.clone(),
            imported: input.imported.clone(),
            runs: vec![],
        });
        self.revision += 1;
        Ok(())
    }

    pub(super) fn saved(&self, input: &Submission) -> Result<bool, String> {
        let Some(t) = self.turns.iter().find(|t| t.id == input.id) else {
            return Ok(false);
        };
        if t.question != input.question
            || t.imported != input.imported
            || (input.thread_id.is_none()
                && !self
                    .threads
                    .iter()
                    .any(|d| d.id == t.id && d.fork == input.fork))
            || t.excerpts != input.excerpts
            || t.external_answer != input.external_answer
            || input
                .thread_id
                .as_ref()
                .is_some_and(|thread| *thread != t.thread_id)
        {
            return Err("This submission was already saved with different material.".into());
        }
        Ok(true)
    }
}

impl Storage {
    // Reading position is a machine-local preference, independent of every
    // project revision and provider approval. It never writes to the project.
    pub fn discussion_position(
        &self,
        id: String,
        position: Option<(String, u32)>,
    ) -> Result<Option<(String, u32)>, String> {
        use rusqlite::OptionalExtension;
        let db = self.registry()?;
        lookup(&db, &id)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS reading_positions (
                project TEXT PRIMARY KEY, discussion TEXT NOT NULL, offset INTEGER NOT NULL
            ) STRICT;",
        )
        .map_err(registry_error)?;
        if let Some((thread, offset)) = position {
            if !valid_id(&thread) {
                return Err("Invalid discussion identity.".into());
            }
            db.execute(
                "INSERT OR REPLACE INTO reading_positions VALUES (?1,?2,?3)",
                params![id, thread, offset],
            )
            .map_err(registry_error)?;
            return Ok(None);
        }
        db.query_row(
            "SELECT discussion,offset FROM reading_positions WHERE project=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(registry_error)
    }

    pub fn edit_conversation(&self, edit: ConversationEdit) -> Result<Project, String> {
        if !edit.watch.is_empty() && edit.document.is_none() {
            return Err("Select the Data item to keep with the file.".into());
        }
        self.transaction(edit.id, |db, p| {
            if edit.revision != p.revision || edit.journal_revision != p.journal.revision {
                return Err(
                    "The conversation or project changed. Review the current text before saving."
                        .into(),
                );
            }
            if let Some(id) = edit.rejoin {
                if edit.organization.is_some() || edit.document.is_some() || edit.decision.is_some()
                {
                    return Err("Undo the branch separately from other edits.".into());
                }
                p.journal.rejoin(&id, db)?;
                p.journal.write(db)?;
                return Ok(((), false));
            }
            if let Some(organization) = edit.organization {
                p.journal.organization = organization;
                p.journal.revision += 1;
                p.journal.write(db)?;
            }
            if let Some(mut decision) = edit.decision {
                runs::check_decision(db, &decision, &p.document)?;
                decision.created = now();
                p.journal.decisions.push(decision);
                p.journal.revision += 1;
                p.journal.write(db)?;
            }
            let changed = edit.document.is_some();
            if let Some(mut doc) = edit.document {
                doc.validate()?;
                if doc.id != p.document.id || doc.root().id != p.document.root().id {
                    return Err("Wrong project or root.".into());
                }
                review::changes(&p.document, &doc)?;
                for binding in edit.watch {
                    self.track_excerpt(db, p, &mut doc, &binding)?;
                }
                p.document = doc;
            }
            Ok(((), changed))
        })
        .map(|(project, _)| project)
    }

    // The first turn uses its UUID for the new project's identity. A repeated save
    // can find it through the registry even after a manual relocation.
    pub(super) fn previous_start(&self, input: &Submission) -> Result<Option<Project>, String> {
        if input.project_id.is_some() {
            return Ok(None);
        }
        if !valid_id(&input.id) || input.thread_id.is_some() {
            return Err("Invalid new conversation.".into());
        }
        let exists: bool = self
            .registry()?
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM locations WHERE id=?1)",
                [&input.id],
                |r| r.get(0),
            )
            .map_err(registry_error)?;
        if !exists {
            return Ok(None);
        }
        let project = self.open(input.id.clone())?;
        if !project.journal.saved(input)? {
            return Err("Start a fresh conversation.".into());
        }
        Ok(Some(project))
    }

    pub(super) fn install_conversation(
        &self,
        journal: Journal,
        history: Vec<Run>,
    ) -> Result<Project, String> {
        let folder = self
            .directory
            .join("projects")
            .join(Uuid::new_v4().to_string());
        fs::create_dir_all(&folder).map_err(|e| format!("Cannot create a local project. {e}"))?;
        let title = format!("Research · {}", &journal.turns[0].id[..8]);
        let document = Document::new(title, "What are we trying to establish?".into());
        let result = self.install_with_history(
            folder.to_string_lossy().into_owned(),
            document,
            history,
            journal,
            true,
        );
        if result.is_err() {
            let _ = fs::remove_dir(&folder);
        }
        result
    }

    pub fn save_conversation(&self, input: Submission) -> Result<Project, String> {
        if let Some(id) = &input.project_id {
            return self
                .transaction(id.clone(), |db, project| {
                    if !project.journal.saved(&input)? {
                        if let Some(parent) = &input.fork {
                            runs::check_parent(
                                &project.journal,
                                &runs::read_history(db, id, None)?,
                                parent,
                            )?;
                        }
                        project.journal.append(&input)?;
                        project.journal.write(db)?;
                    }
                    Ok(((), false))
                })
                .map(|(p, _)| p);
        }
        if let Some(project) = self.previous_start(&input)? {
            return Ok(project);
        }
        let mut journal = Journal::default();
        journal.append(&input)?;
        self.install_conversation(journal, vec![])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn question() -> Submission {
        Submission {
            id: Uuid::new_v4().to_string(),
            project_id: None,
            thread_id: None,
            fork: None,
            question: "Which input changed? Private question".into(),
            excerpts: vec![Excerpt {
                id: Uuid::new_v4().to_string(),
                title: "Private table".into(),
                text: "row A".into(),
                locator: String::new(),
            }],
            external_answer: None,
            imported: None,
        }
    }
    #[test]
    fn first_and_later_saves_are_private_and_idempotent() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Storage::new(tmp.path().into());
        let mut q = question();
        let id = q.id.clone();
        let saved = store.save_conversation(q).unwrap();
        assert_eq!(saved.location.id, id);
        assert!(Path::new(&saved.location.folder).starts_with(tmp.path().join("projects")));
        assert!(!serde_json::to_string(&saved.document)
            .unwrap()
            .contains("Private"));
        q = question();
        q.id = id.clone();
        q.excerpts = saved.journal.turns[0].excerpts.clone();
        store.save_conversation(q).unwrap();
        assert_eq!(store.list().unwrap().len(), 1);
        let mut follow = question();
        follow.project_id = Some(id.clone());
        follow.thread_id = Some(id.clone());
        store.save_conversation(follow).unwrap();
        let project = Storage::new(tmp.path().into()).open(id).unwrap();
        assert_eq!(project.journal.turns.len(), 2);
        assert_eq!(project.journal.threads.len(), 1);
        assert_eq!(project.revision, 1);
    }
    #[test]
    fn failed_install_and_foreign_thread_do_not_mix_projects() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Storage::new(tmp.path().into());
        fs::write(tmp.path().join("projects"), b"occupied").unwrap();
        assert!(store.save_conversation(question()).is_err());
        assert_eq!(store.list().unwrap().len(), 0);
        fs::remove_file(tmp.path().join("projects")).unwrap();
        let a = store.save_conversation(question()).unwrap();
        let b = store.save_conversation(question()).unwrap();
        let mut q = question();
        q.project_id = Some(a.location.id.clone());
        q.thread_id = Some(b.location.id);
        assert!(store.save_conversation(q).is_err());
        assert_eq!(store.open(a.location.id).unwrap().journal.turns.len(), 1);
    }
}
