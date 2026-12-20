//! Explicit private draft copies live in the device registry. Neither project
//! storage nor the in-memory file and approval stores participate in a save.
use super::*;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceDraft {
    id: String,
    project_id: String,
    thread_id: String,
    name: String,
    question: String,
    excerpts: Vec<conversation::Excerpt>,
    needs_files: Vec<String>,
    excluded: Vec<String>,
    only_question: bool,
    project_sources: Vec<String>,
    source_revisions: BTreeMap<String, String>,
    fork: Option<conversation::Fork>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftLabel {
    id: String,
    name: String,
    saved_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftIndex {
    here: Vec<DraftLabel>,
    // Clear all uses exactly the set the researcher confirmed. Never fetch
    // names or text from a different discussion to display a count.
    ids: Vec<String>,
}

fn error(e: rusqlite::Error) -> String {
    format!("Could not access private drafts on this device. {e}")
}

fn local_path(value: &str) -> bool {
    let v = value.trim();
    v.starts_with(['/', '\\'])
        || v.as_bytes().get(1) == Some(&b':') && matches!(v.as_bytes().get(2), Some(b'/' | b'\\'))
}

impl DeviceDraft {
    fn check(&self, store: &Storage) -> Result<(), String> {
        let valid = |s: &String| !s.is_empty() && s.len() <= 256 && !local_path(s);
        let mut ids = HashSet::new();
        if Uuid::try_parse(&self.id).is_err()
            || self.name.trim().is_empty()
            || self.name.len() > 256
            || self.question.len() > 500_000
            || self.excerpts.len() > 100
            || self.excerpts.iter().any(|e| {
                !valid(&e.id)
                    || !ids.insert(&e.id)
                    || e.text.len() > 500_000
                    || e.title.len() > 1000
                    || e.locator.len() > 2000
            })
            || self.needs_files.iter().any(|id| !ids.contains(id))
            || self
                .excluded
                .iter()
                .chain(&self.project_sources)
                .any(|s| !valid(s))
            || self
                .source_revisions
                .iter()
                .any(|(id, rev)| !self.project_sources.contains(id) || !valid(rev))
        {
            return Err(
                "Check the draft name, selected sources and excerpt sizes before saving.".into(),
            );
        }
        if local_path(&self.name)
            || self
                .excerpts
                .iter()
                .any(|e| local_path(&e.title) || local_path(&e.locator))
        {
            return Err(
                "Use a draft name, excerpt title and locator without absolute paths.".into(),
            );
        }
        if self.project_id.is_empty() {
            if self.thread_id.is_empty() && self.project_sources.is_empty() && self.fork.is_none() {
                return Ok(());
            }
        } else {
            let project = store.open(self.project_id.clone())?;
            if self.thread_id.is_empty() && self.fork.is_none() {
                return Ok(());
            }
            if project
                .journal
                .threads
                .iter()
                .any(|t| t.id == self.thread_id)
            {
                if let Some(f) = &self.fork {
                    if !project
                        .journal
                        .turns
                        .iter()
                        .any(|t| t.id == f.turn_id && t.thread_id == self.thread_id)
                    {
                        return Err(
                            "Reopen the original branch before restoring this draft.".into()
                        );
                    }
                    runs::check_parent(
                        &project.journal,
                        &store.run_history(self.project_id.clone())?,
                        f,
                    )?;
                }
                return Ok(());
            }
        }
        Err("This draft belongs to a different project or discussion.".into())
    }
}

impl Storage {
    fn draft_db(&self) -> Result<Connection, String> {
        let db = self.registry()?;
        db.execute_batch(
            "PRAGMA secure_delete=ON;
             CREATE TABLE IF NOT EXISTS private_drafts (
                id TEXT PRIMARY KEY, project TEXT NOT NULL, discussion TEXT NOT NULL,
                name TEXT NOT NULL, saved_at TEXT NOT NULL, payload TEXT NOT NULL
             ) STRICT;",
        )
        .map_err(error)?;
        Ok(db)
    }

    pub fn list_device_drafts(
        &self,
        project_id: String,
        thread_id: String,
    ) -> Result<DraftIndex, String> {
        let db = self.draft_db()?;
        let mut query = db
            .prepare(
                "SELECT id, CASE WHEN project=?1 AND discussion=?2 THEN name END, saved_at
             FROM private_drafts ORDER BY rowid DESC",
            )
            .map_err(error)?;
        let mut rows = query.query(params![project_id, thread_id]).map_err(error)?;
        let mut here = Vec::new();
        let mut ids = Vec::new();
        while let Some(row) = rows.next().map_err(error)? {
            let id: String = row.get(0).map_err(error)?;
            if let Some(name) = row.get(1).map_err(error)? {
                here.push(DraftLabel {
                    id: id.clone(),
                    name,
                    saved_at: row.get(2).map_err(error)?,
                });
            }
            ids.push(id);
        }
        Ok(DraftIndex { here, ids })
    }

    pub fn keep_device_draft(&self, draft: DeviceDraft) -> Result<(), String> {
        draft.check(self)?;
        let payload = serde_json::to_string(&draft).map_err(|e| e.to_string())?;
        // Never replace a previously saved version, even on an ID collision.
        self.draft_db()?.execute(
            "INSERT INTO private_drafts(id,project,discussion,name,saved_at,payload) VALUES(?,?,?,?,?,?)",
            params![draft.id,draft.project_id,draft.thread_id,draft.name,records::now(),payload]
        ).map_err(error)?;
        Ok(())
    }

    pub fn read_device_draft(
        &self,
        id: String,
        project_id: String,
        thread_id: String,
    ) -> Result<DeviceDraft, String> {
        let payload: String = self.draft_db()?.query_row(
            "SELECT payload FROM private_drafts WHERE id=? AND project=? AND discussion=?",
            params![id,project_id,thread_id],|row|row.get(0)
        ).map_err(|_|"This draft is unavailable here. Refresh the list and check the original discussion.".to_owned())?;
        let draft: DeviceDraft = serde_json::from_str(&payload).map_err(|_| {
            "This saved draft could not be read. The original is unchanged.".to_owned()
        })?;
        if draft.id != id || draft.project_id != project_id || draft.thread_id != thread_id {
            return Err("The saved draft does not match this discussion.".into());
        }
        draft.check(self)?;
        Ok(draft)
    }

    pub fn delete_device_drafts(&self, ids: Vec<String>) -> Result<(), String> {
        let mut db = self.draft_db()?;
        let change = db.transaction().map_err(error)?;
        for id in ids {
            change
                .execute("DELETE FROM private_drafts WHERE id=?", [id])
                .map_err(error)?;
        }
        change.commit().map_err(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_explicit_fields_roundtrip_with_exact_owner_and_no_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::new(dir.path().into());
        let id = Uuid::new_v4().to_string();
        let mut value = json!({"id":id,"name":"First","question":"Private α","projectId":"","threadId":"",
            "excerpts":[],"excluded":[],"onlyQuestion":false,"projectSources":[],"sourceRevisions":{},"needsFiles":[]});
        for key in [
            "files",
            "token",
            "digest",
            "permission",
            "retryRun",
            "model",
            "path",
            "queue",
        ] {
            let mut bad = value.clone();
            bad[key] = json!("anything");
            assert!(serde_json::from_value::<DeviceDraft>(bad).is_err());
        }
        store
            .keep_device_draft(serde_json::from_value(value.clone()).unwrap())
            .unwrap();
        value["question"] = json!("Second");
        assert!(store
            .keep_device_draft(serde_json::from_value(value).unwrap())
            .is_err());
        assert!(store
            .list_device_drafts("copy".into(), String::new())
            .unwrap()
            .here
            .is_empty());
        assert!(store
            .read_device_draft(id.clone(), "copy".into(), String::new())
            .is_err());
        assert_eq!(
            store
                .read_device_draft(id.clone(), String::new(), String::new())
                .unwrap()
                .question,
            "Private α"
        );
        store.delete_device_drafts(vec![id]).unwrap();
        assert!(store
            .list_device_drafts(String::new(), String::new())
            .unwrap()
            .ids
            .is_empty());
    }
}
