//! Delete one reviewed target. The registry supplies the filesystem location.
//! Never interpret an item ID, attachment path or project folder as a file to erase.
use super::*;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Deletion {
    id: String,
    folder: String,
    revision: i64,
    journal_revision: u64,
    target: Target,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Target {
    Project,
    Discussion { id: String },
    Item { id: String },
}

impl Deletion {
    fn check(&self, project: &Project) -> Result<(), String> {
        if self.folder != project.location.folder
            || self.revision != project.revision
            || self.journal_revision != project.journal.revision
        {
            return Err("The project changed. Reopen it and review the deletion again.".into());
        }
        Ok(())
    }
}

fn clear_local(db: &Connection, project: &str, thread: Option<&str>) -> Result<(), String> {
    // Inside a project transaction the registry is an attached database.
    let schema = if thread.is_some() { "registry" } else { "main" };
    for (table, owner) in [
        ("private_drafts", "project"),
        ("reading_positions", "project"),
        ("approved_inputs", "project_id"),
        ("attached_inputs", "project_id"),
        ("role_defaults", "owner"),
    ] {
        if thread.is_some() && owner != "project" {
            continue;
        }
        let exists = db
            .table_exists(Some(schema), table)
            .map_err(registry_error)?;
        if exists {
            let sql = format!("DELETE FROM {schema}.{table} WHERE {owner}=?1");
            if let Some(thread) = thread {
                db.execute(
                    &format!("{sql} AND discussion=?2"),
                    params![project, thread],
                )
            } else {
                db.execute(&sql, [project])
            }
            .map_err(registry_error)?;
        }
    }
    recovery::clear_recovery(db, project, thread)
}

fn delete_discussion(db: &Connection, project: &mut Project, thread: &str) -> Result<(), String> {
    let journal = &mut project.journal;
    let mut turns = HashSet::new();
    let mut runs = HashSet::new();
    for turn in journal.turns.iter().filter(|t| t.thread_id == thread) {
        turns.insert(turn.id.clone());
        runs.extend(turn.runs.iter().cloned());
    }
    if turns.is_empty() {
        return Err("This discussion is unavailable.".into());
    }
    if let Some(child) = journal
        .threads
        .iter()
        .find(|t| t.fork.as_ref().is_some_and(|f| turns.contains(&f.turn_id)))
    {
        return Err(format!(
            "The branch “{}” needs this discussion. Remove that branch first.",
            child.title
        ));
    }
    journal.forget_thread(thread, &turns);
    journal.decisions.retain(|d| !runs.contains(&d.run_id));
    journal.revision += 1;
    journal.write(db)?;
    if !runs.is_empty() {
        runs::delete_discussion_runs(db, project, runs)?;
    }
    clear_local(db, &project.document.id, Some(thread))
}

fn delete_item(db: &Connection, project: &mut Project, id: &str) -> Result<(), String> {
    let doc = &mut project.document;
    if id == doc.root().id || !doc.items.iter().any(|i| i.id == id) {
        return Err("Select a saved item other than the project root.".into());
    }
    for item in &doc.items {
        if item.parent_id.as_deref() == Some(id) {
            return Err(format!(
                "Move or remove the subsection “{}” first.",
                item.title
            ));
        }
        let fields = &item.extra;
        if fields
            .get("assessment")
            .and_then(|a| a["inputs"].as_array())
            .is_some_and(|inputs| inputs.iter().any(|d| d["source"] == id))
            || fields
                .get("inputVersions")
                .and_then(Value::as_array)
                .is_some_and(|pins| pins.iter().any(|pin| pin["itemId"] == id))
            || fields.get("origin").is_some_and(|o| o["itemId"] == id)
        {
            return Err(format!(
                "“{}” depends on this item. Review its evidence first.",
                item.title
            ));
        }
    }
    if let Some(run) = doc
        .items
        .iter()
        .find(|i| i.id == id)
        .and_then(|item| item.extra.get("origin"))
        .and_then(|origin| origin["runId"].as_str())
    {
        runs::unlink_finding(db, run, id)?;
    }
    doc.items.retain(|i| i.id != id);
    if db
        .table_exists(Some("registry"), "attached_inputs")
        .map_err(registry_error)?
    {
        db.execute(
            "DELETE FROM registry.attached_inputs WHERE project_id=?1 AND item_id=?2",
            params![doc.id, id],
        )
        .map_err(registry_error)?;
    }
    doc.links.retain(|l| l.from != id && l.to != id);
    doc.updated = records::now();
    for item in &mut doc.items {
        if let Some(context) = &mut item.context_ids {
            let before = context.len();
            context.retain(|other| other != id);
            if context.len() != before {
                item.updated.clone_from(&doc.updated);
            }
        }
    }
    if project.journal.forget_section(id, &doc.root().id) {
        project.journal.revision += 1;
        project.journal.write(db)?;
    }
    Ok(())
}

impl Storage {
    pub fn delete_record(&self, deletion: Deletion) -> Result<Option<Project>, String> {
        // Match comparison launch lock order and hold both across the commit.
        let busy = "Finish active work and comparisons before deleting.";
        let comparison = self.comparison.try_lock().map_err(|_| busy)?;
        let active = self.active.try_lock().map_err(|_| busy)?;
        if comparison.is_some() || active.is_some() {
            return Err(busy.into());
        }
        if matches!(deletion.target, Target::Project) {
            self.delete_project(&deletion)?;
            return Ok(None);
        }
        let (project, ()) = self.transaction(deletion.id.clone(), |db, project| {
            deletion.check(project)?;
            db.execute_batch("PRAGMA secure_delete=ON;")
                .map_err(registry_error)?;
            match &deletion.target {
                Target::Item { id } => delete_item(db, project, id)?,
                Target::Discussion { id } => delete_discussion(db, project, id)?,
                Target::Project => unreachable!(),
            }
            Ok(((), true))
        })?;
        Ok(Some(project))
    }

    fn delete_project(&self, deletion: &Deletion) -> Result<(), String> {
        let mut registry = self.registry()?;
        registry
            .execute_batch("PRAGMA secure_delete=ON;")
            .map_err(registry_error)?;
        // Every project write attaches this registry. Prevent relocation and
        // competing writes until the reviewed database has been removed.
        let tx = registry
            .transaction_with_behavior(TransactionBehavior::Exclusive)
            .map_err(registry_error)?;
        let location = lookup(&tx, &deletion.id)?;
        let folder = Path::new(&location.folder);
        let path = project_path(&location.folder)?;
        backup::directory(folder)?;
        backup::regular_file(&path)?;
        for suffix in ["-journal", "-wal", "-shm"] {
            if folder
                .join(format!("{PROJECT_DB}{suffix}"))
                .try_exists()
                .map_err(|e| e.to_string())?
            {
                return Err(
                    "Close other copies of this project and reopen it before deleting.".into(),
                );
            }
        }
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let snapshot = db
            .transaction_with_behavior(TransactionBehavior::Exclusive)
            .map_err(|e| format!("Cannot lock the project for deletion. {e}"))?;
        deletion.check(&read_project(&snapshot, location)?)?;
        clear_local(&tx, &deletion.id, None)?;
        tx.execute("DELETE FROM locations WHERE id=?1", [&deletion.id])
            .map_err(registry_error)?;
        // Windows locks an open SQLite file. Close it immediately before unlinking.
        drop(snapshot);
        drop(db);
        fs::remove_file(&path).map_err(|e| format!("Cannot delete {PROJECT_DB}. {e}"))?;
        tx.commit().map_err(registry_error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    fn request(project: &Project, target: Target) -> Deletion {
        Deletion {
            id: project.location.id.clone(),
            folder: project.location.folder.clone(),
            revision: project.revision,
            journal_revision: project.journal.revision,
            target,
        }
    }

    #[test]
    fn protects_children_and_evidence_and_updates_search() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().join("registry"));
        let mut doc = record_tests::review_fixture();
        doc.items[3].parent_id = Some("s".into());
        doc.items[1].extra.insert("assessment".into(), json!({
            "claim":"","assumptions":"","limits":"",
            "inputs":[{"id":"d","source":"r","title":"Paper","revision":"then","recorded":"old","locator":"","quote":""}]
        }));
        let p = store
            .install(tmp.path().to_str().unwrap().into(), doc)
            .unwrap();
        let item = |id: &str| Target::Item { id: id.into() };
        for id in ["root", "s", "r", "absent"] {
            assert!(store.delete_record(request(&p, item(id))).is_err());
        }
        let stale = request(&p, item("r"));
        let mut doc = p.document;
        doc.items[1].extra.remove("assessment");
        let p = store.save_document(p.location.id, p.revision, doc).unwrap();
        assert!(store.delete_record(stale).is_err());
        let after = store
            .delete_record(request(&p, item("r")))
            .unwrap()
            .unwrap();
        assert!(after.document.links.is_empty());
        assert!(after.document.items[1]
            .context_ids
            .as_ref()
            .unwrap()
            .is_empty());
        let saved = store.open(after.location.id.clone()).unwrap();
        assert!(saved.document.items.iter().all(|i| i.id != "r"));
        assert!(store
            .search(saved.location.id, "Factorial designs".into())
            .unwrap()
            .is_empty());
    }

    fn question(project: Option<&Project>, parent: Option<&str>) -> Submission {
        let mut data = json!({
            "id":Uuid::new_v4().to_string(),
            "projectId":project.map(|p| &p.location.id),
            "question":"A private question?",
            "externalAnswer":"Measurements."
        });
        if let Some(id) = parent {
            data["fork"] = json!({"turnId":id,"quote":"Measurements."});
        }
        serde_json::from_value(data).unwrap()
    }

    #[test]
    fn protects_branches_and_persists_last_discussion_removal() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().into());
        let first = store.save_conversation(question(None, None)).unwrap();
        let id = first.location.id.clone();
        let thread = |id: &str| Target::Discussion { id: id.into() };
        let branch = store
            .save_conversation(question(Some(&first), Some(&id)))
            .unwrap();
        let child = &branch.journal.threads[1].id;
        assert!(store.delete_record(request(&branch, thread(&id))).is_err());
        let after = store
            .delete_record(request(&branch, thread(child)))
            .unwrap()
            .unwrap();
        assert!(store.delete_record(request(&first, thread(&id))).is_err());
        let empty = store
            .delete_record(request(&after, thread(&id)))
            .unwrap()
            .unwrap();
        let reopened = store.open(id).unwrap();
        assert_eq!(empty.journal.revision, reopened.journal.revision);
        assert!(reopened.journal.turns.is_empty());
        assert!(reopened.journal.threads.is_empty());
        assert!(!store.list().unwrap()[0].title.contains("private"));
    }

    #[test]
    fn protects_running_work_and_deletes_chat_history_atomically() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().into());
        let id = Uuid::new_v4().to_string();
        let input =
            json!({"model":"Sim Analyst","input":{"id":id,"question":"A private question"}});
        let preview = store
            .preview_turn(serde_json::from_value(input.clone()).unwrap())
            .unwrap();
        let progress = store
            .send_turn(
                serde_json::from_value(input).unwrap(),
                json!(preview)["digest"].as_str().unwrap().into(),
            )
            .unwrap();
        let working = store.open(id.clone()).unwrap();
        assert!(store
            .delete_record(request(&working, Target::Project))
            .is_err());
        let run = json!(progress)["run"]["id"].as_str().unwrap().to_string();
        store
            .advance_simulation(id.clone(), run.clone(), 1)
            .unwrap();
        store
            .promote_result(id.clone(), run, id.clone(), None)
            .unwrap();
        let saved = store.open(id.clone()).unwrap();
        let target = || Target::Discussion { id: id.clone() };
        assert!(store.delete_record(request(&saved, target())).is_err());
        assert_eq!(store.open(id.clone()).unwrap().journal.turns.len(), 1);
        let finding = saved.document.items.last().unwrap().id.clone();
        let p = store
            .delete_record(request(&saved, Target::Item { id: finding }))
            .unwrap()
            .unwrap();
        assert!(
            json!(store.run_history(id.clone()).unwrap())[0]["attempts"][0]["findingId"].is_null()
        );
        store.delete_record(request(&p, target())).unwrap();
        assert!(store.run_history(id.clone()).unwrap().is_empty());
        assert!(store.open(id).unwrap().journal.turns.is_empty());
    }

    #[test]
    fn removes_only_the_reviewed_database_and_its_device_records() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().join("registry"));
        let p = store
            .create(
                tmp.path().to_str().unwrap().into(),
                "Manual".into(),
                "Question?".into(),
            )
            .unwrap();
        let other = store.save_conversation(question(None, None)).unwrap();
        let id = &p.location.id;
        let project_file = tmp.path().join(PROJECT_DB);
        let side_file = tmp.path().join("notes.md");
        fs::write(&side_file, b"preserve").unwrap();
        store.list_device_drafts(id.clone(), "".into()).unwrap();
        let db = store.registry().unwrap();
        for project in [id, &other.location.id] {
            db.execute(
                "INSERT INTO private_drafts VALUES (?1,?1,'','test','now','draft')",
                [project],
            )
            .unwrap();
        }
        let mut moved = request(&p, Target::Project);
        moved.folder = other.location.folder.clone();
        assert!(store.delete_record(moved).is_err());
        let hard_link = tmp.path().join("hard-link");
        fs::hard_link(&project_file, &hard_link).unwrap();
        assert!(store.delete_record(request(&p, Target::Project)).is_err());
        fs::remove_file(hard_link).unwrap();
        let updated = store
            .save(id.clone(), p.revision, "Revised?".into())
            .unwrap();
        assert!(store.delete_record(request(&p, Target::Project)).is_err());
        assert!(project_file.exists());
        assert!(store
            .delete_record(request(&updated, Target::Project))
            .unwrap()
            .is_none());
        assert!(!project_file.exists());
        assert_eq!(fs::read(side_file).unwrap(), b"preserve");
        assert_eq!(store.list().unwrap().len(), 1);
        assert_eq!(
            db.query_row("SELECT project FROM private_drafts", [], |row| row
                .get::<_, String>(0))
                .unwrap(),
            other.location.id
        );
        assert!(store.open(other.location.id).is_ok());
    }
}
