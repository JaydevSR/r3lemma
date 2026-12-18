use super::*;
use tempfile::{tempdir, TempDir};

fn fixture() -> (TempDir, Storage, String) {
    let dir = tempdir().unwrap();
    let store = Storage::new(dir.path().join("registry"));
    let mut doc = super::super::record_tests::review_fixture();
    let other = json!({"id":"t2","title":"Explain the difference","depth":"Quick assessment",
        "details":"Compare the two settings","selected":true,"done":false});
    doc.items[1]
        .tasks
        .push(serde_json::from_value(other).unwrap());
    let p = store
        .install(dir.path().to_str().unwrap().into(), doc)
        .unwrap();
    (dir, store, p.document.id)
}

fn approve(store: &Storage, id: &str, scope: WorkScope, settings: Settings) -> WorkPreview {
    let rev = store.open(id.into()).unwrap().revision;
    let preview = store
        .work_preview(id.into(), rev, scope.clone(), Some(settings.clone()), None)
        .unwrap();
    store
        .work_preview(id.into(), rev, scope, Some(settings), Some(preview.digest))
        .unwrap()
}

fn step(store: &Storage, run: &Run) -> Progress {
    store
        .advance_simulation(run.project_id.clone(), run.id.clone(), run.calls)
        .unwrap()
}

fn delegation_fixture(store: &Storage, id: &str) -> (Run, WorkScope) {
    let mut settings = Settings::initial(&WorkScope::Batch);
    settings.instructions = "Private planning note".into();
    let preview = approve(store, id, WorkScope::Batch, settings);
    let mut batch = store
        .start_simulation(id.into(), WorkScope::Batch, preview.digest)
        .unwrap();
    while batch.state == "Working" {
        batch = step(store, &batch).run;
    }
    assert_eq!(batch.state, "Completed");
    assert!(json!(batch).get("delegatedFrom").is_none());
    let scope = serde_json::from_value(json!({
        "kind":"delegate", "runId":batch.id, "taskId":"t"
    }))
    .unwrap();
    (batch, scope)
}

#[test]
fn delegation_uses_only_the_approved_worker_exchange_and_stays_in_history() {
    let (_tmp, store, id) = fixture();
    let (parent, scope) = delegation_fixture(&store, &id);
    let original = &parent.attempts[1];
    let mut project = store.open(id.clone()).unwrap();
    let section = &mut project.document.items[1];
    section.tasks[0].selected = true;
    section.tasks[0].result = Some("Later correction".into());
    section.guidance = "New private context".into();
    let project = store
        .save_document(id.clone(), project.revision, project.document)
        .unwrap();
    let initial = store
        .work_preview(id.clone(), project.revision, scope.clone(), None, None)
        .unwrap();
    assert_eq!(initial.settings.model, "Sim Reviewer");
    assert_eq!(initial.settings.limit, 1);
    assert!(initial.settings.workers.is_empty() && initial.blocked.is_none());
    let mut settings = initial.settings;
    settings.instructions = "Examine the stated units.".into();
    let preview = approve(&store, &id, scope.clone(), settings.clone());
    assert_ne!(initial.digest, preview.digest);
    assert_eq!(preview.messages.len(), 1);
    let request = &preview.messages[0];
    assert_eq!(request.role, "worker");
    assert_eq!(request.task_id.as_deref(), Some("t"));
    assert_eq!(request.sources, original.request.sources);
    assert!(request.text.contains(&original.request.text));
    assert!(request.text.contains(original.response.as_str().unwrap()));
    assert!(request.text.contains(&settings.instructions));
    for private in [
        "Explain the difference",
        "Private planning note",
        "New private context",
        "Later correction",
    ] {
        assert!(!request.text.contains(private));
    }
    settings.model = "Sim Analyst".into();
    let changed = store
        .work_preview(
            id.clone(),
            project.revision,
            scope.clone(),
            Some(settings.clone()),
            None,
        )
        .unwrap();
    assert!(!changed.current);
    let approved = approve(&store, &id, scope.clone(), settings);
    assert!(store
        .start_simulation(id.clone(), scope.clone(), preview.digest)
        .is_err());
    let run = store
        .start_simulation(id.clone(), scope.clone(), approved.digest.clone())
        .unwrap();
    assert_eq!(
        json!(run)["delegatedFrom"],
        json!({"runId":parent.id,"taskId":"t"})
    );
    assert_eq!(run.calls, 1);
    assert_eq!(run.attempts.len(), 1);
    assert_eq!(run.attempts[0].request, *request);
    assert_eq!(run.attempts[0].model, "Sim Analyst");
    let done = step(&store, &run);
    assert_eq!(done.run.state, "Completed");
    assert!(done.run.attempts[0].response.is_string());
    assert_eq!(json!(done.project), json!(project));
    assert_eq!(json!(step(&store, &run).run), json!(done.run));
    assert!(store
        .start_simulation(id.clone(), scope, approved.digest)
        .is_err());
    assert!(store
        .promote_result(id.clone(), run.id.clone(), "t".into())
        .is_err());
    let recurse = WorkScope::Delegate {
        run_id: run.id,
        task_id: "t".into(),
    };
    assert!(store
        .work_preview(id.clone(), project.revision, recurse, None, None)
        .is_err());
    assert_eq!(json!(store.open(id.clone()).unwrap()), json!(project));
    assert_eq!(
        json!(store.run_history(id).unwrap()),
        json!([done.run, parent])
    );
}

#[test]
fn delegation_rejects_unfinished_or_foreign_sources_and_invalid_settings() {
    let (_tmp, store, id) = fixture();
    let (mut parent, scope) = delegation_fixture(&store, &id);
    for settings in [
        Settings {
            limit: 2,
            ..Settings::initial(&scope)
        },
        Settings {
            workers: vec!["Sim Analyst".into()],
            ..Settings::initial(&scope)
        },
        Settings {
            scenario: "failure".into(),
            ..Settings::initial(&scope)
        },
        Settings {
            preferences: "Private plan".into(),
            ..Settings::initial(&scope)
        },
        Settings {
            model: "Sim Editor".into(),
            ..Settings::initial(&scope)
        },
    ] {
        let preview = approve(&store, &id, scope.clone(), settings);
        assert!(store
            .start_simulation(id.clone(), scope.clone(), preview.digest)
            .is_err());
    }
    let preview = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let project = store.open(id.clone()).unwrap();
    let db = open_database(&project.location.folder, OpenFlags::SQLITE_OPEN_READ_WRITE).unwrap();
    let invalid = |run: &Run| {
        save(&db, run, &Value::Null).unwrap();
        assert!(store
            .work_preview(id.clone(), project.revision, scope.clone(), None, None)
            .is_err());
    };
    parent.project_id = uid();
    invalid(&parent);
    parent.project_id = id.clone();
    parent.calls = 1;
    invalid(&parent);
    parent.calls = 3;
    parent.attempts[2].request.task_id = Some("t".into());
    invalid(&parent);
    parent.attempts[2].request.task_id = Some("t2".into());
    parent.attempts[1].state = "Needs review".into();
    invalid(&parent);
    parent.attempts[1].state = "Completed".into();
    parent.attempts[1].response = Value::Null;
    invalid(&parent);
    parent.attempts[1].response = json!("Edited after approval");
    save(&db, &parent, &Value::Null).unwrap();
    assert!(store
        .start_simulation(id.clone(), scope, preview.digest)
        .is_err());
    assert_eq!(store.run_history(id).unwrap().len(), 1);
}

#[test]
fn delegation_stop_restart_and_restore_never_redeliver_or_retry_as_a_batch() {
    let (tmp, store, id) = fixture();
    let (parent, scope) = delegation_fixture(&store, &id);
    let mut project = store.open(id.clone()).unwrap();
    project.document.items[1].tasks[0].selected = true;
    let project = store
        .save_document(id.clone(), project.revision, project.document)
        .unwrap();
    let launch = || {
        let mut settings = Settings::initial(&scope);
        settings.scenario = "delayed".into();
        let preview = approve(&store, &id, scope.clone(), settings);
        store
            .start_simulation(id.clone(), scope.clone(), preview.digest)
            .unwrap()
    };
    let stopped = launch();
    store.stop_run(id.clone(), stopped.id.clone()).unwrap();
    let retry = WorkScope::Retry {
        run_id: stopped.id.clone(),
        task_ids: vec!["t".into()],
    };
    assert!(store
        .work_preview(id.clone(), project.revision, retry, None, None)
        .is_err());
    let completed = step(&store, &launch()).run;
    let active = launch();
    assert_eq!(step(&store, &stopped).run.state, "Stopped");
    drop(store);
    let store = Storage::new(tmp.path().join("registry"));
    assert!(store
        .advance_simulation(id.clone(), active.id.clone(), 1)
        .is_err());
    assert_eq!(json!(store.open(id.clone()).unwrap()), json!(project));
    let backup = tempdir().unwrap();
    let restored = tempdir().unwrap();
    let path = backup.path().to_str().unwrap().to_string();
    store.backup(id, path.clone()).unwrap();
    let copy = store
        .restore(path, restored.path().to_str().unwrap().into())
        .unwrap();
    let copy_id = copy.document.id;
    let mut history = store.run_history(copy_id.clone()).unwrap();
    assert_eq!(history.len(), 4);
    assert_eq!(history[0].state, "Interrupted");
    assert_eq!(history[1].state, "Completed");
    assert_eq!(
        history[1].attempts[0].response,
        completed.attempts[0].response
    );
    assert_eq!(history[2].state, "Stopped");
    assert_eq!(history[3].id, parent.id);
    assert!(history.iter().all(|run| run.project_id == copy_id));
    assert_eq!(
        json!(history[0])["delegatedFrom"],
        json!({"runId":parent.id,"taskId":"t"})
    );
    let fresh = store
        .work_preview(copy_id.clone(), copy.revision, scope, None, None)
        .unwrap();
    assert!(!fresh.current);
    let db = open_database(&copy.location.folder, OpenFlags::SQLITE_OPEN_READ_WRITE).unwrap();
    history[1].delegated_from.as_mut().unwrap().run_id = uid();
    save(&db, &history[1], &Value::Null).unwrap();
    assert!(store.run_history(copy_id).is_err());
}

#[test]
fn stop_is_scoped_and_confirmation_and_delivery_cannot_be_replayed() {
    let (_tmp, store, id) = fixture();
    let scope = WorkScope::Rework {
        item_id: "s".into(),
    };
    let preview = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let run = store
        .start_simulation(id.clone(), scope.clone(), preview.digest.clone())
        .unwrap();
    let original = json!(store.open(id.clone()).unwrap());
    assert!(store.stop_run(uid(), run.id.clone()).is_err());
    assert!(store.stop_run(id.clone(), uid()).is_err());
    let stopped = store.stop_run(id.clone(), run.id.clone()).unwrap();
    assert_eq!(stopped.state, "Stopped");
    assert_eq!(stopped.attempts[0].state, "Interrupted");
    assert_eq!(stopped.calls, 1);
    assert!(store
        .start_simulation(id.clone(), scope.clone(), preview.digest)
        .is_err());
    let new = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let replacement = store
        .start_simulation(id.clone(), scope, new.digest)
        .unwrap();
    assert_eq!(json!(step(&store, &run).project), original);
    assert!(store.stop_run(id.clone(), run.id).is_err());
    assert_eq!(step(&store, &replacement).run.state, "Completed");
    assert_eq!(store.run_history(id).unwrap().len(), 2);
}

#[test]
fn orphaned_worker_is_never_delivered_and_saved_work_can_be_promoted() {
    let (tmp, store, id) = fixture();
    let scope = WorkScope::Batch;
    let preview = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let run = store
        .start_simulation(id.clone(), scope, preview.digest)
        .unwrap();
    let first = step(&store, &step(&store, &run).run);
    drop(store);
    for _ in 0..2 {
        let reopened = Storage::new(tmp.path().join("registry"));
        let history = reopened.run_history(id.clone()).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].calls, 3);
        assert_eq!(history[0].attempts[2].state, "Interrupted");
        assert!(reopened
            .advance_simulation(id.clone(), run.id.clone(), 3)
            .is_err());
        assert_eq!(
            json!(reopened.open(id.clone()).unwrap()),
            json!(first.project)
        );
    }
    let store = Storage::new(tmp.path().join("registry"));
    let promoted = store
        .promote_result(id.clone(), run.id.clone(), "t".into())
        .unwrap();
    assert_eq!(promoted.run.state, "Interrupted");
    assert!(promoted.run.attempts[1].finding_id.is_some());
    let retry = |ids: &[&str]| WorkScope::Retry {
        run_id: run.id.clone(),
        task_ids: ids.iter().map(|t| t.to_string()).collect(),
    };
    for ids in [vec![], vec!["t"], vec!["t2", "t2"], vec!["other"]] {
        assert!(store
            .work_preview(
                id.clone(),
                promoted.project.revision,
                retry(&ids),
                None,
                None
            )
            .is_err());
    }
    let scope = retry(&["t2"]);
    let preview = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    assert_eq!(preview.messages.len(), 2);
    store
        .save(
            id.clone(),
            promoted.project.revision,
            "Revised objective".into(),
        )
        .unwrap();
    assert!(store.start_simulation(id, scope, preview.digest).is_err());
}

#[test]
fn invalid_schedules_never_dispatch_a_worker() {
    let (_tmp, store, id) = fixture();
    for mode in ["missing", "duplicate", "extra", "wrongDepth", "unapproved"] {
        let mut settings = Settings::initial(&WorkScope::Batch);
        settings.scenario = mode.into();
        let preview = approve(&store, &id, WorkScope::Batch, settings);
        let run = store
            .start_simulation(id.clone(), WorkScope::Batch, preview.digest)
            .unwrap();
        let failed = step(&store, &run);
        assert_eq!(failed.run.calls, 1);
        assert_eq!(failed.run.state, "Failed");
        assert!(failed.run.attempts[1..]
            .iter()
            .all(|a| a.state == "Not started"));
        assert_eq!(failed.project.revision, 1);
    }
    for limit in [1, 2, 51] {
        let mut settings = Settings::initial(&WorkScope::Batch);
        settings.limit = limit;
        let preview = approve(&store, &id, WorkScope::Batch, settings);
        assert!(store
            .start_simulation(id.clone(), WorkScope::Batch, preview.digest)
            .is_err());
    }
    assert_eq!(store.run_history(id).unwrap().len(), 5);
}

#[test]
fn only_approved_inputs_run_sequentially_and_promotion_is_idempotent() {
    let (tmp, store, id) = fixture();
    let mut config = Settings::initial(&WorkScope::Batch);
    let initial = approve(&store, &id, WorkScope::Batch, config.clone());
    config.model = "Sim Coordinator".into();
    config.limit = 3;
    config.instructions = "Assign one task at a time.".into();
    let preview = approve(&store, &id, WorkScope::Batch, config);
    assert!(store
        .start_simulation(id.clone(), WorkScope::Batch, initial.digest)
        .is_err());
    let run = store
        .start_simulation(id.clone(), WorkScope::Batch, preview.digest.clone())
        .unwrap();
    assert!(store
        .start_simulation(id.clone(), WorkScope::Batch, preview.digest)
        .is_err());
    assert_eq!(run.calls, 1);
    let planned = step(&store, &run).run;
    assert_eq!(planned.calls, 2);
    assert_eq!(planned.attempts[2].state, "Waiting");
    assert_eq!(step(&store, &run).run.calls, 2);
    let first = step(&store, &planned);
    let section = &first.project.document.items[1];
    assert!(!section.tasks[0].selected && !section.tasks[0].done && section.tasks[2].selected);
    assert_eq!(first.run.calls, 3);
    assert_eq!(
        store.open(id.clone()).unwrap().document.items[1].tasks[0].result,
        section.tasks[0].result
    );
    let complete = step(&store, &first.run);
    assert_eq!(complete.run.state, "Completed");
    assert_eq!(complete.run.calls, 3);
    assert_eq!(complete.project.revision, 3);
    let reopened = Storage::new(tmp.path().join("registry"));
    let history = reopened.run_history(id.clone()).unwrap();
    assert_eq!(history.len(), 1);
    for (i, a) in history[0].attempts.iter().enumerate() {
        assert_eq!(a.request, preview.messages[i]);
        assert_eq!(
            a.model,
            ["Sim Coordinator", "Sim Analyst", "Sim Reviewer"][i]
        );
    }
    let promote = || {
        reopened
            .promote_result(id.clone(), run.id.clone(), "t".into())
            .unwrap()
    };
    let promoted = promote();
    let finding = promoted.run.attempts[1].finding_id.as_ref().unwrap();
    assert_eq!(
        find(&promoted.project.document, finding).unwrap().status,
        "In review"
    );
    assert!(promoted
        .project
        .document
        .links
        .iter()
        .any(|l| &l.from == finding && l.to == "r"));
    assert!(promoted
        .project
        .document
        .links
        .iter()
        .any(|l| l.from == "s" && &l.to == finding));
    assert_eq!(promote().project.revision, promoted.project.revision);
    assert_eq!(
        step(&store, &first.run).project.revision,
        promoted.project.revision
    );
}

#[test]
fn target_and_evidence_edits_keep_delayed_results_separate() {
    for scope in [
        WorkScope::Rework {
            item_id: "s".into(),
        },
        WorkScope::Batch,
    ] {
        let (_tmp, store, id) = fixture();
        let settings = Settings::initial(&scope);
        let reviewed = approve(&store, &id, scope.clone(), settings.clone());
        let mut doc = store.open(id.clone()).unwrap().document;
        doc.items[2].summary = "Amended reference".into();
        store.save_document(id.clone(), 1, doc).unwrap();
        assert!(store
            .start_simulation(id.clone(), scope.clone(), reviewed.digest)
            .is_err());
        assert!(store.run_history(id.clone()).unwrap().is_empty());
        let preview = approve(&store, &id, scope.clone(), settings);
        let mut run = store
            .start_simulation(id.clone(), scope.clone(), preview.digest)
            .unwrap();
        if matches!(scope, WorkScope::Batch) {
            run = step(&store, &run).run;
        }
        let mut doc = store.open(id.clone()).unwrap().document;
        doc.items[2].summary = "Further evidence changes".into();
        let expected = json!(doc);
        store.save_document(id.clone(), 2, doc).unwrap();
        let mut reply = step(&store, &run);
        while reply.run.state == "Working" {
            reply = step(&store, &reply.run);
        }
        assert_eq!(reply.run.state, "Needs review");
        assert_eq!(reply.project.revision, 3);
        assert_eq!(json!(reply.project.document), expected);
        assert!(!reply.run.attempts.last().unwrap().response.is_null());
    }
}

#[test]
fn restored_history_keeps_promotions_and_never_resumes_work() {
    let (_tmp, store, id) = fixture();
    let preview = approve(
        &store,
        &id,
        WorkScope::Batch,
        Settings::initial(&WorkScope::Batch),
    );
    let mut batch = store
        .start_simulation(id.clone(), WorkScope::Batch, preview.digest)
        .unwrap();
    while batch.state == "Working" {
        batch = step(&store, &batch).run;
    }
    let promoted = store
        .promote_result(id.clone(), batch.id.clone(), "t".into())
        .unwrap();
    let scope = WorkScope::Rework {
        item_id: "s".into(),
    };
    let reviewed = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let active = store
        .start_simulation(id.clone(), scope, reviewed.digest)
        .unwrap();
    let backup = tempdir().unwrap();
    let restored = tempdir().unwrap();
    let path = backup.path().to_str().unwrap().to_string();
    store.backup(id.clone(), path.clone()).unwrap();
    let copy = store
        .restore(path, restored.path().to_str().unwrap().to_owned())
        .unwrap();
    let copy_id = copy.document.id;
    let runs = store.run_history(copy_id.clone()).unwrap();
    assert_eq!(runs.len(), 2);
    assert_eq!(runs[0].state, "Interrupted");
    assert!(store
        .advance_simulation(copy_id.clone(), active.id.clone(), 1)
        .is_err());
    assert_eq!(
        runs[1].attempts[1].finding_id,
        promoted.run.attempts[1].finding_id
    );
    assert_eq!(
        store
            .promote_result(copy_id, batch.id, "t".into())
            .unwrap()
            .project
            .revision,
        1
    );
    assert_eq!(step(&store, &active).run.state, "Completed");
}

#[test]
fn rework_replay_cannot_duplicate_history_or_apply_a_late_edit() {
    let (_tmp, store, id) = fixture();
    let scope = WorkScope::Rework {
        item_id: "s".into(),
    };
    let preview = approve(&store, &id, scope.clone(), Settings::initial(&scope));
    let run = store.start_simulation(id, scope, preview.digest).unwrap();
    let first = step(&store, &run);
    assert_eq!(first.run.state, "Completed");
    assert_eq!(first.project.document.items[1].history.len(), 2);
    assert_eq!(json!(first.project), json!(step(&store, &run).project));
}
