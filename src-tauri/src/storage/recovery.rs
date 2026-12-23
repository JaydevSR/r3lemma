//! Opt-in recovery is scoped to this device. No file grants, excerpts,
//! history, provider options or approvals are recoverable this way.
use super::*;

#[derive(Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Unsent {
    id: String,
    project_id: String,
    thread_id: String,
    question: String,
}

pub(super) fn clear_recovery(
    db: &Connection,
    project: &str,
    thread: Option<&str>,
) -> Result<(), String> {
    let attached = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name='registry')",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(registry_error)?;
    let schema = if attached { "registry" } else { "main" };
    if db
        .table_exists(Some(schema), "recovery_questions")
        .map_err(registry_error)?
    {
        db.execute(
            &format!("DELETE FROM {schema}.recovery_questions WHERE project=?1 AND (?2 IS NULL OR discussion=?2)"),
            params![project, thread],
        ).map_err(registry_error)?;
    }
    Ok(())
}

impl Storage {
    fn recovery_db(&self) -> Result<Connection, String> {
        let db = self.registry()?;
        db.execute_batch(
            "PRAGMA secure_delete=ON;
             CREATE TABLE IF NOT EXISTS recovery_questions(
                id TEXT PRIMARY KEY, session TEXT NOT NULL, project TEXT NOT NULL,
                discussion TEXT NOT NULL, question TEXT NOT NULL
             ) STRICT;",
        )
        .map_err(registry_error)?;
        Ok(db)
    }

    pub fn save_recovery(&self, session: &str, drafts: Vec<Unsent>) -> Result<(), String> {
        if Uuid::try_parse(session).is_err()
            || drafts.iter().any(|d| {
                Uuid::try_parse(&d.id).is_err()
                    || d.project_id.len() > 256
                    || d.thread_id.len() > 256
                    || d.question.is_empty()
                    || d.question.len() > 500_000
            })
        {
            return Err("Question recovery supports up to 500 KB per question.".into());
        }
        let mut db = self.recovery_db()?;
        let tx = db.transaction().map_err(registry_error)?;
        tx.execute("DELETE FROM recovery_questions WHERE session=?", [session])
            .map_err(registry_error)?;
        for d in drafts {
            tx.execute(
                "INSERT INTO recovery_questions VALUES (?,?,?,?,?)",
                params![d.id, session, d.project_id, d.thread_id, d.question],
            )
            .map_err(registry_error)?;
        }
        tx.commit().map_err(registry_error)
    }

    pub fn recover_questions(
        &self,
        session: &str,
        project: &str,
        thread: &str,
    ) -> Result<Vec<Unsent>, String> {
        let db = self.recovery_db()?;
        let mut query = db
            .prepare(
                "SELECT id,question FROM recovery_questions
             WHERE session<>? AND project=? AND discussion=? ORDER BY rowid DESC",
            )
            .map_err(registry_error)?;
        let rows = query
            .query_map(params![session, project, thread], |r| {
                Ok(Unsent {
                    id: r.get(0)?,
                    project_id: project.into(),
                    thread_id: thread.into(),
                    question: r.get(1)?,
                })
            })
            .map_err(registry_error)?;
        rows.collect::<rusqlite::Result<_>>()
            .map_err(registry_error)
    }

    pub fn forget_recovery(&self, id: Option<String>) -> Result<(), String> {
        self.recovery_db()?
            .execute(
                "DELETE FROM recovery_questions WHERE ?1 IS NULL OR id=?1",
                [id],
            )
            .map_err(registry_error)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_is_private_scoped_and_cleared_on_discard() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::new(dir.path().into());
        let session = Uuid::new_v4().to_string();
        let draft = |thread: &str| Unsent {
            id: Uuid::new_v4().to_string(),
            project_id: "project".into(),
            thread_id: thread.into(),
            question: "Where is α?".into(),
        };
        store
            .save_recovery(&session, vec![draft("one"), draft("two")])
            .unwrap();
        assert!(store
            .recover_questions(&session, "project", "one")
            .unwrap()
            .is_empty());
        assert!(store
            .recover_questions("next", "copy", "one")
            .unwrap()
            .is_empty());
        assert_eq!(
            store.recover_questions("next", "project", "one").unwrap()[0].question,
            "Where is α?"
        );
        let db = Connection::open_in_memory().unwrap();
        db.execute(
            "ATTACH DATABASE ? AS registry",
            [dir.path().join("registry.sqlite3").to_string_lossy()],
        )
        .unwrap();
        clear_recovery(&db, "project", Some("one")).unwrap();
        assert!(store
            .recover_questions("next", "project", "one")
            .unwrap()
            .is_empty());
        assert_eq!(
            store
                .recover_questions("next", "project", "two")
                .unwrap()
                .len(),
            1
        );
        store.save_recovery(&session, vec![]).unwrap();
        assert!(store
            .recover_questions("next", "project", "two")
            .unwrap()
            .is_empty());
        store.save_recovery(&session, vec![draft("one")]).unwrap();
        clear_recovery(&store.registry().unwrap(), "project", None).unwrap();
        assert!(store
            .recover_questions("next", "project", "one")
            .unwrap()
            .is_empty());
    }
}
