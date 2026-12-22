use super::*;

fn review(store: &Storage, request: &Value, model: &str) -> ComparisonPreview {
    let digest = store.preview_turn(parse(request)).unwrap().digest;
    store
        .prepare_comparison(parse(request), digest, model.into())
        .unwrap()
}

fn approve(store: &Storage, preview: &ComparisonPreview) -> Result<Progress, String> {
    store.approve_comparison(preview.comparison_id.clone(), preview.approval.clone())
}

fn next(store: &Storage, preview: &ComparisonPreview) -> Result<ComparisonPreview, String> {
    store.review_second(preview.comparison_id.clone())
}

#[test]
fn paused_review_keeps_the_inputs_but_consumes_the_approval() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let a = review(&s, &request(), "Sim Analyst");
    let withdraw =
        |p: &ComparisonPreview| s.withdraw_second(p.comparison_id.clone(), p.approval.clone());
    assert!(withdraw(&a).is_err());
    let first = approve(&s, &a).unwrap().run;
    advance(&s, &first);
    let b = next(&s, &a).unwrap();
    assert!(withdraw(&a).is_err());
    withdraw(&b).unwrap();
    assert!(s.check_restart().is_err());
    assert!(withdraw(&b).is_err());
    assert!(approve(&s, &b).is_err());
    let resumed = next(&s, &a).unwrap();
    assert_eq!(a.preview.text, resumed.preview.text);
    assert_ne!(b.approval, resumed.approval);
    assert!(withdraw(&b).is_err());
    assert!(approve(&s, &b).is_err());
    assert_eq!(s.run_history(first.project_id.clone()).unwrap().len(), 1);
    let second = approve(&s, &resumed).unwrap().run;
    assert!(s.check_restart().is_err());
    assert!(approve(&s, &resumed).is_err());
    advance(&s, &second);
    s.check_restart().unwrap();
    assert_eq!(s.run_history(first.project_id).unwrap().len(), 2);
}

#[test]
fn one_approval_per_launch_and_no_approval_in_saved_work() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let a = review(&s, &request(), "Sim Analyst");
    assert!(s.list().unwrap().is_empty());
    assert!(next(&s, &a).is_err());
    assert!(s
        .approve_comparison(a.comparison_id.clone(), a.preview.digest.clone())
        .is_err());
    let first = approve(&s, &a).unwrap().run;
    let id = first.project_id.clone();
    assert!(approve(&s, &a).is_err());
    assert!(next(&s, &a).is_err());
    let completed = advance(&s, &first);
    assert_eq!(completed.run.state, "Completed");
    assert!(approve(&s, &a).is_err());
    let b = next(&s, &a).unwrap();
    assert_eq!(s.run_history(id.clone()).unwrap().len(), 1);
    assert_ne!(b.approval, a.approval);
    assert_eq!(a.preview.text, b.preview.text);
    assert!(!b.preview.text.contains("No model evaluated your question"));
    assert!(next(&s, &a).is_err());
    assert!(approve(&s, &a).is_err());
    let second = approve(&s, &b).unwrap().run;
    assert!(approve(&s, &b).is_err());
    let done = advance(&s, &second);
    assert!(approve(&s, &b).is_err());
    assert!(next(&s, &a).is_err());
    let history = s.run_history(id.clone()).unwrap();
    assert_eq!(history.len(), 2);
    assert!(history
        .iter()
        .all(|r| r.state == "Completed" && r.calls == 1));
    assert_ne!(first.id, second.id);
    assert_eq!(
        first.attempts[0].request.text,
        second.attempts[0].request.text
    );
    assert!(done.project.journal.decisions.is_empty());
    assert_eq!(done.project.revision, completed.project.revision);
    assert_eq!(done.project.journal.turns.len(), 2);
    assert!(done.project.document.root().tasks.is_empty());
    validate_origins(&done.project.journal, &history).unwrap();
    let durable = json!([history, done.project]).to_string();
    for token in [&a.approval, &a.comparison_id, &b.approval] {
        assert!(!durable.contains(token));
    }
    let path = |name: &str| {
        let p = dir.path().join(name);
        fs::create_dir(&p).unwrap();
        p.to_string_lossy().to_string()
    };
    let backup = path("private");
    s.backup(id, backup.clone()).unwrap();
    let copy = s.restore(backup, path("restored")).unwrap();
    let mut runs = s.run_history(copy.location.id).unwrap();
    validate_origins(&copy.journal, &runs).unwrap();
    runs[0].attempts[0]
        .request
        .text
        .insert_str(0, "Injected reply");
    assert!(validate_origins(&copy.journal, &runs).is_err());
}

#[test]
fn frozen_branch_keeps_older_history_guidance_and_source_revisions() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let mut parent = request();
    parent["input"]["externalAnswer"] = json!("OLD ANSWER");
    let p = s.save_conversation(parse(&parent).input).unwrap();
    let id = p.location.id;
    let mut doc = p.document;
    doc.items[0].summary = "SOURCE-MATERIAL".into();
    doc.items[0].guidance = "PROJECT-GUIDANCE".into();
    s.save_document(id.clone(), p.revision, doc).unwrap();
    let mut v = request();
    v["input"]["projectId"] = json!(id);
    v["input"]["fork"] = json!({"turnId":id,"quote":"OLD ANSWER","alternative":"FORK-GUIDANCE"});
    v["projectSources"] = json!(["root"]);
    let a = review(&s, &v, "Sim Analyst");
    let run = approve(&s, &a).unwrap().run;
    let saved = advance(&s, &run);
    let b = next(&s, &a).unwrap();
    assert_eq!(a.preview.text, b.preview.text);
    assert_eq!(b.preview.record.history, vec![id.clone()]);
    assert_eq!(a.preview.record.materials, b.preview.record.materials);
    assert!(b.preview.record.materials[0].revision.is_some());
    for text in [
        "SOURCE-MATERIAL",
        "PROJECT-GUIDANCE",
        "FORK-GUIDANCE",
        "OLD ANSWER",
        "Private x=2",
    ] {
        assert!(b.preview.text.contains(text));
    }
    assert!(!b
        .preview
        .text
        .contains(saved.run.attempts[0].response.as_str().unwrap()));
    let done = advance(&s, &approve(&s, &b).unwrap().run);
    assert_eq!(done.project.journal.threads.len(), 2);
    validate_origins(&done.project.journal, &s.run_history(id).unwrap()).unwrap();
}

#[test]
fn cancelled_superseded_and_restarted_approvals_do_not_run() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let v = request();
    let old = review(&s, &v, "Sim Analyst");
    let cancelled = review(&s, &v, "Sim Analyst");
    assert!(approve(&s, &old).is_err());
    s.cancel_comparison(cancelled.comparison_id.clone())
        .unwrap();
    assert!(approve(&s, &cancelled).is_err());
    assert!(s.list().unwrap().is_empty());
    let a = review(&s, &v, "Sim Analyst");
    let one = advance(&s, &approve(&s, &a).unwrap().run);
    let b = next(&s, &a).unwrap();
    s.cancel_comparison(b.comparison_id.clone()).unwrap();
    assert!(approve(&s, &b).is_err());
    assert!(next(&s, &a).is_err());
    let c = review(&s, &request(), "Sim Analyst");
    let two = advance(&s, &approve(&s, &c).unwrap().run);
    let d = next(&s, &c).unwrap();
    drop(s);
    let s = Storage::new(dir.path().into());
    assert!(approve(&s, &d).is_err());
    assert!(next(&s, &c).is_err());
    for p in [one, two] {
        let history = s.run_history(p.run.project_id).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].state, "Completed");
        validate_origins(&p.project.journal, &history).unwrap();
    }
}

#[test]
fn stopped_or_interrupted_first_answer_cannot_authorize_a_second() {
    for stop in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().into());
        let a = review(&s, &request(), "Sim Analyst");
        let p = approve(&s, &a).unwrap();
        let id = p.run.project_id;
        if stop {
            s.stop_run(id.clone(), p.run.id).unwrap();
            assert!(next(&s, &a).is_err());
        }
        drop(s);
        let s = Storage::new(dir.path().into());
        assert!(next(&s, &a).is_err());
        let history = s.run_history(id).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(
            history[0].state,
            if stop { "Stopped" } else { "Interrupted" }
        );
        validate_origins(&p.project.journal, &history).unwrap();
    }
}

#[test]
fn edits_before_either_launch_expire_the_review_even_when_text_is_unchanged() {
    for after_first in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().into());
        let p = s.save_conversation(parse(&request()).input).unwrap();
        let mut v = request();
        let id = p.location.id;
        v["input"]["projectId"] = json!(id);
        v["projectSources"] = json!(["root"]);
        let a = review(&s, &v, "Sim Analyst");
        let preview = if after_first {
            advance(&s, &approve(&s, &a).unwrap().run);
            next(&s, &a).unwrap()
        } else {
            a
        };
        let mut doc = p.document;
        doc.items[0].updated = "2026-12-01T10:00:00Z".into();
        s.save_document(id.clone(), p.revision, doc).unwrap();
        assert!(approve(&s, &preview).unwrap_err().contains("changed"));
        assert!(approve(&s, &preview).is_err());
        assert_eq!(s.run_history(id).unwrap().len(), usize::from(after_first));
        assert!(s.active.lock().unwrap().is_none());
    }
}

#[test]
fn selected_files_are_rechecked_before_both_launches_and_before_second_review() {
    for stage in 0..3 {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().join("store"));
        let path = dir.path().join("evidence.txt");
        fs::write(&path, "sample").unwrap();
        let candidates = json!(s
            .list_text_files(vec![path.to_string_lossy().to_string()])
            .unwrap());
        let token = candidates[0]["token"].as_str().unwrap();
        let selected = json!(s.read_text_file(token.into()).unwrap());
        let mut v = request();
        let excerpt = uid();
        v["input"]["excerpts"] =
            json!([{"id":excerpt,"text":"sample","title":"evidence.txt","locator":"Lines 1–1"}]);
        v["files"] =
            json!([{"id":excerpt,"token":token,"digest":selected["digest"],"start":0,"end":6}]);
        let a = review(&s, &v, "Sim Analyst");
        let id = if stage > 0 {
            Some(advance(&s, &approve(&s, &a).unwrap().run).run.project_id)
        } else {
            None
        };
        let b = (stage == 2).then(|| next(&s, &a).unwrap());
        fs::write(&path, "edited").unwrap();
        let error = if stage == 1 {
            next(&s, &a).unwrap_err()
        } else {
            approve(&s, b.as_ref().unwrap_or(&a)).unwrap_err()
        };
        assert!(error.contains("file changed"), "{error}");
        fs::write(&path, "sample").unwrap();
        assert!(next(&s, &a).is_err());
        assert!(approve(&s, b.as_ref().unwrap_or(&a)).is_err());
        if let Some(id) = id {
            assert_eq!(s.run_history(id).unwrap().len(), 1);
        } else {
            assert!(s.list().unwrap().is_empty());
        }
    }
}

#[test]
fn a_changed_second_destination_blocks_either_approval_before_dispatch() {
    for after_first in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().into());
        s.edit_provider(ProviderEdit::Server { port: Some(32123) })
            .unwrap();
        let a = review(&s, &request(), "local:32123:fixture");
        let b = if after_first {
            let first = approve(&s, &a).unwrap();
            advance(&s, &first.run);
            Some(next(&s, &a).unwrap())
        } else {
            None
        };
        s.edit_provider(ProviderEdit::Server { port: Some(32124) })
            .unwrap();
        assert!(approve(&s, b.as_ref().unwrap_or(&a))
            .unwrap_err()
            .contains("endpoint changed"));
        assert!(s.active.lock().unwrap().is_none());
        assert_eq!(s.list().unwrap().len(), usize::from(after_first));
    }
}

#[test]
fn interrupted_second_attempt_keeps_both_records_and_cannot_be_replayed() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let a = review(&s, &request(), "Sim Analyst");
    let one = advance(&s, &approve(&s, &a).unwrap().run);
    let b = next(&s, &a).unwrap();
    let two = approve(&s, &b).unwrap();
    let id = one.run.project_id;
    drop(s);
    let s = Storage::new(dir.path().into());
    assert!(approve(&s, &b).is_err());
    assert!(next(&s, &a).is_err());
    assert!(s.advance_simulation(id.clone(), two.run.id, 1).is_err());
    let history = s.run_history(id.clone()).unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].state, "Interrupted");
    assert_eq!(history[1].state, "Completed");
    assert_eq!(
        history[1].attempts[0].response,
        one.run.attempts[0].response
    );
    validate_origins(&s.open(id).unwrap().journal, &history).unwrap();
}

#[test]
fn changing_the_provider_session_expires_both_the_original_and_second_review() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    s.edit_provider(ProviderEdit::Server { port: Some(32123) })
        .unwrap();
    let v = request();
    let a = review(&s, &v, "local:32123:fixture");
    s.change_session("local").unwrap();
    assert!(approve(&s, &a).unwrap_err().contains("provider session"));
    assert!(s.list().unwrap().is_empty());
    let a = review(&s, &v, "local:32123:fixture");
    let first = advance(&s, &approve(&s, &a).unwrap().run);
    let b = next(&s, &a).unwrap();
    s.change_session("local").unwrap();
    assert!(approve(&s, &b).unwrap_err().contains("provider session"));
    assert!(approve(&s, &b).is_err());
    assert_eq!(s.run_history(first.run.project_id).unwrap().len(), 1);
}

#[test]
fn racing_approvals_and_a_failed_commit_never_repeat_a_launch() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let a = review(&s, &request(), "Sim Analyst");
    let (left, right) = std::thread::scope(|scope| {
        let launch = scope.spawn(|| approve(&s, &a));
        (approve(&s, &a), launch.join().unwrap())
    });
    assert_ne!(left.is_ok(), right.is_ok());
    let first = advance(&s, &left.or(right).unwrap().run);
    let b = next(&s, &a).unwrap();
    let db = open_database(
        &first.project.location.folder,
        OpenFlags::SQLITE_OPEN_READ_WRITE,
    )
    .unwrap();
    db.execute_batch("CREATE TRIGGER pause_write BEFORE INSERT ON work_runs BEGIN SELECT RAISE(ABORT,'fixture interrupted commit'); END;").unwrap();
    assert!(approve(&s, &b).is_err());
    db.execute_batch("DROP TRIGGER pause_write").unwrap();
    assert!(approve(&s, &b).is_err());
    assert!(s.active.lock().unwrap().is_none());
    assert_eq!(
        s.open(first.run.project_id.clone())
            .unwrap()
            .journal
            .turns
            .len(),
        1
    );
    assert_eq!(s.run_history(first.run.project_id).unwrap().len(), 1);
}
