use super::*;
mod paired;

#[test]
fn failed_install_and_failed_commit_do_not_spend_another_approval() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::new(dir.path().into());
    let v = request();
    let preview = store.preview_turn(parse(&v)).unwrap();
    fs::write(dir.path().join("projects"), b"occupied").unwrap();
    assert!(store.send_turn(parse(&v), preview.digest.clone()).is_err());
    assert!(store.active.lock().unwrap().is_none());
    assert!(store.list().unwrap().is_empty());
    fs::remove_file(dir.path().join("projects")).unwrap();
    let p = store.send_turn(parse(&v), preview.digest).unwrap();
    let db = open_database(
        &p.project.location.folder,
        OpenFlags::SQLITE_OPEN_READ_WRITE,
    )
    .unwrap();
    db.execute_batch("CREATE TRIGGER pause_write BEFORE UPDATE ON work_runs BEGIN SELECT RAISE(ABORT,'fixture interrupted commit'); END;").unwrap();
    let id = p.project.location.id;
    assert!(store
        .advance_simulation(id.clone(), p.run.id.clone(), 1)
        .is_err());
    assert_eq!(store.open(id.clone()).unwrap().journal.revision, 1);
    db.execute_batch("DROP TRIGGER pause_write").unwrap();
    let done = advance(&store, &p.run);
    assert_eq!(done.run.state, "Completed");
    let repeat = advance(&store, &p.run);
    assert_eq!(repeat.project.journal.revision, 2);
    assert_eq!(store.run_history(id).unwrap().len(), 1);
}

#[test]
fn changed_provider_session_endpoint_and_model_require_a_new_approval() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::new(dir.path().into());
    store
        .edit_provider(ProviderEdit::Server { port: Some(32123) })
        .unwrap();
    let mut v = request();
    v["model"] = json!("local:32123:fixture");
    let p = store.preview_turn(parse(&v)).unwrap();
    let mut switched = v.clone();
    switched["model"] = json!("local:32123:other");
    assert!(store.send_turn(parse(&switched), p.digest.clone()).is_err());
    store.change_session("local").unwrap();
    assert!(store.send_turn(parse(&v), p.digest).is_err());
    let p = store.preview_turn(parse(&v)).unwrap();
    store
        .edit_provider(ProviderEdit::Server { port: Some(32124) })
        .unwrap();
    assert!(store.send_turn(parse(&v), p.digest).is_err());
    assert!(store.list().unwrap().is_empty());
    assert!(store.active.lock().unwrap().is_none());
}

#[test]
fn fork_stops_at_parent_and_excludes_private_notes_and_siblings() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let first = advance(&s, &start(&s, &request()).run);
    let id = first.run.project_id;
    let mut later = request();
    later["input"]["projectId"] = json!(id);
    later["input"]["threadId"] = json!(id);
    later["input"]["question"] = json!("NEVER-LATER");
    advance(&s, &start(&s, &later).run);
    let mut branch = request();
    branch["input"]["projectId"] = json!(id);
    branch["input"]["fork"] =
        json!({"turnId":id,"quote":"evaluated your question","alternative":"TEMPORARY-ONLY"});
    branch["input"]["question"] = json!("BRANCH-ONLY");
    let preview = s.preview_turn(parse(&branch)).unwrap();
    assert!(preview.text.contains("TEMPORARY-ONLY") && !preview.text.contains("NEVER-LATER"));
    let b = advance(&s, &start(&s, &branch).run);
    let mut sibling = branch.clone();
    sibling["input"]["id"] = json!(uid());
    sibling["input"]["question"] = json!("Sibling");
    sibling["input"]["fork"]["alternative"] = Value::Null;
    let mut follow = request();
    follow["input"]["projectId"] = json!(id);
    follow["input"]["threadId"] = branch["input"]["id"].clone();
    let old = s.preview_turn(parse(&follow)).unwrap();
    let mut org = json!(b.project.journal.organization);
    org["notes"] = json!([
        {"id":uid(),"turnId":branch["input"]["id"],"scope":"private","text":"NEVER-PRIVATE"},
        {"id":uid(),"turnId":branch["input"]["id"],"scope":"branch","text":"BRANCH-GUIDANCE"},
        {"id":uid(),"turnId":id,"scope":"project","text":"SHARED-GUIDANCE"}]);
    let edit=serde_json::from_value(json!({"id":id,"revision":b.project.revision,"journalRevision":b.project.journal.revision,"organization":org})).unwrap();
    s.edit_conversation(edit).unwrap();
    assert!(s.send_turn(parse(&follow), old.digest).is_err());
    let path = s.preview_turn(parse(&follow)).unwrap();
    assert!(path.text.contains("TEMPORARY-ONLY") && path.text.contains("BRANCH-GUIDANCE"));
    assert!(!path.text.contains("NEVER-PRIVATE") && !path.text.contains("NEVER-LATER"));
    let other = s.preview_turn(parse(&sibling)).unwrap();
    assert!(other.text.contains("SHARED-GUIDANCE"));
    for canary in [
        "NEVER-PRIVATE",
        "BRANCH-ONLY",
        "TEMPORARY-ONLY",
        "BRANCH-GUIDANCE",
        "NEVER-LATER",
    ] {
        assert!(!other.text.contains(canary));
    }
    sibling["input"]["fork"]["turnId"] = later["input"]["id"].clone();
    assert!(s.send_turn(parse(&sibling), other.digest).is_err());
}
fn request() -> Value {
    json!({"model":"Sim Analyst","input":{"id":uid(),"question":"Private research question","excerpts":[{"id":uid(),"text":"Private x=2","title":"Table","locator":"row 1"}]}})
}
fn parse(v: &Value) -> ChatRequest {
    serde_json::from_value(v.clone()).unwrap()
}
fn start(store: &Storage, v: &Value) -> Progress {
    let p = store.preview_turn(parse(v)).unwrap();
    store.send_turn(parse(v), p.digest).unwrap()
}
fn advance(s: &Storage, r: &Run) -> Progress {
    s.advance_simulation(r.project_id.clone(), r.id.clone(), 1)
        .unwrap()
}

#[test]
fn single_use_and_interrupted_delivery() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let mut v = request();
    let preview = s.preview_turn(parse(&v)).unwrap();
    assert!(s.list().unwrap().is_empty());
    assert!(s.send_turn(parse(&v), "invalid".into()).is_err());
    let p = s.send_turn(parse(&v), preview.digest.clone()).unwrap();
    assert!(s.send_turn(parse(&v), preview.digest.clone()).is_err());
    assert_eq!(s.list().unwrap().len(), 1);
    let id = p.project.location.id.clone();
    assert_eq!(s.run_history(id.clone()).unwrap()[0].state, "Working");
    drop(s);
    let s = Storage::new(dir.path().into());
    assert_eq!(s.run_history(id.clone()).unwrap()[0].state, "Interrupted");
    assert!(s.send_turn(parse(&v), preview.digest).is_err());
    assert!(s
        .advance_simulation(id.clone(), p.run.id.clone(), 1)
        .is_err());
    v["input"]["projectId"] = json!(id);
    v["input"]["threadId"] = json!(id);
    v["retryRun"] = json!(p.run.id);
    let retry = start(&s, &v);
    assert_ne!(p.run.id, retry.run.id);
    assert_eq!(
        s.stop_run(id.clone(), retry.run.id.clone()).unwrap().state,
        "Stopped"
    );
    assert!(s.preview_turn(parse(&v)).is_err());
    v["retryRun"] = json!(retry.run.id);
    let last = start(&s, &v);
    assert_eq!(advance(&s, &retry.run).run.state, "Stopped");
    let done = advance(&s, &last.run);
    assert_eq!(done.run.state, "Completed");
    assert_eq!(
        advance(&s, &last.run).project.journal.revision,
        done.project.journal.revision
    );
    assert_eq!(done.project.journal.turns.len(), 1);
    assert_eq!(done.project.journal.turns[0].runs.len(), 3);
    assert!(done.project.document.root().tasks.is_empty());
    assert!(s.preview_turn(parse(&v)).is_err());
    assert_eq!(s.run_history(id).unwrap().len(), 3);
}

#[test]
fn selection_is_scoped_and_checked_at_dispatch() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let v = request();
    let first = advance(&s, &start(&s, &v).run);
    let id = first.run.project_id;
    let mut other = request();
    other["input"]["projectId"] = json!(id);
    other["input"]["question"] = json!("UNRELATED THREAD");
    advance(&s, &start(&s, &other).run);
    let mut follow = request();
    follow["input"]["projectId"] = json!(id);
    follow["input"]["threadId"] = json!(id);
    follow["input"]["question"] = json!("Continue");
    let before = s.preview_turn(parse(&follow)).unwrap();
    assert!(before.text.contains("Private research question"));
    assert!(!before.text.contains("UNRELATED"));
    let mut doc = first.project.document;
    doc.items[0].summary = "An unrelated edit".into();
    let updated = s.save_document(id.clone(), 1, doc).unwrap();
    assert_eq!(
        before.digest,
        s.preview_turn(parse(&follow)).unwrap().digest
    );
    follow["projectSources"] = json!(["root"]);
    let selected = s.preview_turn(parse(&follow)).unwrap();
    assert!(selected.text.contains("An unrelated edit"));
    let mut doc = updated.document;
    doc.items[0].summary = "Source changed".into();
    s.save_document(id.clone(), 2, doc).unwrap();
    assert!(s.send_turn(parse(&follow), selected.digest).is_err());
    follow["onlyQuestion"] = json!(true);
    let alone = s.preview_turn(parse(&follow)).unwrap();
    assert!(!alone.text.contains("Private"));
    assert!(!alone.text.contains("Source changed"));
    follow["input"]["question"] = json!("A".repeat(500_000));
    assert!(s.preview_turn(parse(&follow)).is_err());
    assert_eq!(s.run_history(id).unwrap().len(), 2);
}

#[test]
fn unusable_optional_fields_do_not_discard_an_answer() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let mut p = start(&s, &request());
    let id = p.project.journal.turns[0].excerpts[0].id.clone();
    p.run.finish(&mut p.project.document,json!({
        "answer":"Usable answer","title":17,
        "citations":[{"id":"invented","locator":"row 1"},{"id":id,"locator":"wrong"},{"id":id,"locator":"row 1"}],
        "suggestions":[{"kind":"delete","text":"destroy"}, {"kind":"correct","targetId":id,"revision":"","quote":"Private","text":"new"}]
    }));
    assert_eq!(p.run.state, "Completed");
    assert_eq!(p.run.attempts[0].response, "Usable answer");
    let record = p.run.chat.unwrap();
    assert_eq!(record.citations.len(), 1);
    assert!(record.suggestions.is_empty());
    assert!(record.title.is_none());
}

#[test]
fn private_backup_restores_attempts_but_no_approval() {
    let dir = tempfile::tempdir().unwrap();
    let path = |name: &str| dir.path().join(name).to_string_lossy().to_string();
    let s = Storage::new(dir.path().into());
    let first = advance(&s, &start(&s, &request()).run);
    let id = first.run.project_id.clone();
    let mut saved = request();
    saved["input"]["projectId"] = json!(id);
    saved["input"]["threadId"] = json!(id);
    saved["input"]["externalAnswer"] = json!("Private external answer");
    s.save_conversation(parse(&saved).input).unwrap();
    let mut working = request();
    working["input"]["projectId"] = json!(id);
    let active = start(&s, &working);
    s.export(id.clone(), path("shared.json")).unwrap();
    let content = fs::read_to_string(path("shared.json")).unwrap();
    assert!(!content.contains("Private") && !content.contains("conversation.v1"));
    for name in ["backup", "copy"] {
        fs::create_dir(path(name)).unwrap()
    }
    s.backup(id.clone(), path("backup")).unwrap();
    let mut copy = s.restore(path("backup"), path("copy")).unwrap();
    assert_ne!(copy.location.id, id);
    let runs = s.run_history(copy.location.id.clone()).unwrap();
    assert_eq!(runs[0].state, "Interrupted");
    assert_eq!(runs[1].state, "Completed");
    assert_eq!(
        copy.journal.turns[1].external_answer.as_deref(),
        Some("Private external answer")
    );
    assert!(s
        .advance_simulation(copy.location.id, active.run.id.clone(), 1)
        .is_err());
    assert_eq!(advance(&s, &active.run).run.state, "Completed");
    copy.journal.turns[0].runs[0] = uid();
    assert!(validate_origins(&copy.journal, &runs).is_err());
}

#[test]
fn history_names_omitted_attachments_until_explicitly_included_again() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let mut first = request();
    first["input"]["excerpts"][0]["title"] = json!("earlier.csv");
    let id = advance(&s, &start(&s, &first).run).run.project_id;
    let mut follow = request();
    follow["input"]["projectId"] = json!(id);
    follow["input"]["threadId"] = json!(id);
    follow["input"]["excerpts"] = json!([]);
    let preview = s.preview_turn(parse(&follow)).unwrap();
    let reports = preview.record.omissions.unwrap();
    assert_eq!(reports.len(), 1);
    assert_eq!(reports[0].reason, OmissionReason::NotReattached);
    assert_eq!(reports[0].title.as_deref(), Some("earlier.csv"));
    assert!(!preview.text.contains("earlier.csv"));
    let next = advance(&s, &start(&s, &follow).run);
    let mut history = s.run_history(id).unwrap();
    validate_origins(&next.project.journal, &history).unwrap();
    let record = history[0].chat.as_mut().unwrap();
    record.omissions.as_mut().unwrap()[0].title = Some("unrelated.csv".into());
    assert!(validate_origins(&next.project.journal, &history).is_err());
    follow["input"]["id"] = json!(uid());
    follow["input"]["excerpts"] = first["input"]["excerpts"].clone();
    let included = s.preview_turn(parse(&follow)).unwrap();
    assert!(included.omitted.is_empty());
    assert!(included.text.contains("earlier.csv"));
}

#[test]
fn omission_report_tracks_exact_admission_order_and_never_enters_provider_text() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let mut first = request();
    first["input"]["externalAnswer"] = json!("Tiny");
    let project = s.save_conversation(parse(&first).input).unwrap();
    let id = project.location.id;
    let pair = |question: &str, reply: Option<&str>| {
        let mut v = request();
        v["input"]["projectId"] = json!(id);
        v["input"]["threadId"] = json!(id);
        v["input"]["question"] = json!(question);
        v["input"]["externalAnswer"] = json!(reply);
        v
    };
    let save = |v: &Value| {
        s.save_conversation(parse(v).input)
            .unwrap()
            .journal
            .turns
            .last()
            .unwrap()
            .id
            .clone()
    };
    let large = "測".repeat(166_650);
    let oversized = save(&pair("μ", Some(&large)));
    let missing = save(&pair("No answer", None));
    let stopped = start(&s, &pair("Stopped", None));
    let stopped_turn = stopped.project.journal.turns.last().unwrap().id.clone();
    s.stop_run(id.clone(), stopped.run.id.clone()).unwrap();
    let skipped = save(&pair("Hidden", Some("Private")));
    let reply = pair("Next", Some("Small reply"));
    let recent = save(&reply);
    let mut v = pair("New question", None);
    v["input"]["threadId"] = Value::Null;
    v["input"]["fork"] = json!({"turnId":recent,"quote":"Small reply"});
    let excerpt = v["input"]["excerpts"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    v["excluded"] = json!([excerpt, skipped]);
    let p = s.preview_turn(parse(&v)).unwrap();
    let entries = p.record.omissions.as_ref().unwrap();
    assert_eq!(
        p.omitted,
        [
            excerpt.clone(),
            skipped,
            stopped_turn,
            missing,
            oversized,
            id,
            reply["input"]["excerpts"][0]["id"]
                .as_str()
                .unwrap()
                .to_owned()
        ]
    );
    assert_eq!(entries[0].kind, OmittedKind::Excerpt);
    assert_eq!(
        entries[0].bytes,
        Some(format!("Source id {excerpt} · Table · locator [row 1]\nPrivate x=2\n\n").len())
    );
    assert_eq!(entries[1].reason, OmissionReason::Excluded);
    assert_eq!(entries[2].reason, OmissionReason::UnfinishedReply);
    assert_eq!(entries[2].attempt.as_ref(), Some(&stopped.run.id));
    assert_eq!(entries[2].bytes, None);
    assert_eq!(entries[3].reason, OmissionReason::MissingReply);
    assert_eq!(entries[3].bytes, None);
    assert_eq!(entries[4].reason, OmissionReason::DoesNotFit);
    assert_eq!(
        entries[4].bytes,
        Some(format!("Earlier question\nμ\nExternally supplied answer\n{large}\n\n").len())
    );
    assert_eq!(entries[4].remaining, Some(p.limit - p.text.len()));
    assert_eq!(entries[5].reason, OmissionReason::AfterLimit);
    assert_eq!(entries[6].reason, OmissionReason::NotReattached);
    assert_eq!(entries[6].title.as_deref(), Some("Table"));
    assert_eq!(p.record.history, [recent]);
    assert_eq!(p.text,format!("{RULES}\n\nResearcher guidance\nExplore this quoted passage from the parent discussion. [Small reply]\n\nEarlier question\nNext\nExternally supplied answer\nSmall reply\n\nCurrent question\nNew question"));
    v["onlyQuestion"] = json!(true);
    let plain = s.preview_turn(parse(&v)).unwrap();
    assert!(
        !plain.text.contains('\r'),
        "Use LF in the bundled instructions"
    );
    assert_eq!(
        plain.text,
        format!("{RULES}\n\nCurrent question\nNew question")
    );
    assert!(plain
        .record
        .omissions
        .unwrap()
        .iter()
        .all(|o| o.reason == OmissionReason::QuestionOnly));
    assert!(s.send_turn(parse(&v), p.digest).is_err());
}

#[test]
fn history_uses_complete_recent_pairs_and_restoration_rejects_cross_branch_inputs() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::new(dir.path().into());
    let mut v = request();
    v["input"]["externalAnswer"] = json!(format!("OMIT-OLD-PAIR{}", "x".repeat(300_000)));
    let first = store.save_conversation(parse(&v).input).unwrap();
    let id = first.location.id;
    let mut sibling = request();
    sibling["input"]["projectId"] = json!(id);
    sibling["input"]["externalAnswer"] = json!("OMIT-SIBLING");
    store.save_conversation(parse(&sibling).input).unwrap();
    let mut recent = request();
    recent["input"]["projectId"] = json!(id);
    recent["input"]["threadId"] = json!(id);
    recent["input"]["externalAnswer"] = json!(format!("RECENT{}END", "y".repeat(240_000)));
    store.save_conversation(parse(&recent).input).unwrap();
    let mut next = request();
    next["input"]["projectId"] = json!(id);
    next["input"]["threadId"] = json!(id);
    let p = store.preview_turn(parse(&next)).unwrap();
    assert_eq!(
        p.omitted,
        vec![
            id.clone(),
            recent["input"]["excerpts"][0]["id"]
                .as_str()
                .unwrap()
                .to_owned()
        ]
    );
    assert_eq!(
        p.record.history,
        vec![recent["input"]["id"].as_str().unwrap()]
    );
    assert!(p
        .text
        .contains(recent["input"]["externalAnswer"].as_str().unwrap()));
    assert!(!p.text.contains("OMIT-"));
    let finished = advance(&store, &start(&store, &next).run);
    let journal = finished.project.journal;
    let mut runs = store.run_history(id).unwrap();
    validate_origins(&journal, &runs).unwrap();
    runs[0].chat.as_mut().unwrap().history =
        vec![sibling["input"]["id"].as_str().unwrap().to_owned()];
    assert!(validate_origins(&journal, &runs).is_err());
}

#[test]
fn promotion_rechecks_the_locator_and_revision_even_when_text_is_unchanged() {
    let dir = tempfile::tempdir().unwrap();
    let s = Storage::new(dir.path().into());
    let p = s.save_conversation(parse(&request()).input).unwrap();
    let id = p.location.id;
    let mut v = request();
    v["input"]["projectId"] = json!(id);
    v["input"]["threadId"] = json!(id);
    v["projectSources"] = json!(["root"]);
    let finished = advance(&s, &start(&s, &v).run);
    let run = finished.run.id;
    let task = finished.project.journal.turns.last().unwrap().id.clone();
    let compare = || {
        s.compare_evidence(id.clone(), run.clone(), task.clone(), None)
            .unwrap()
    };
    assert!(compare().digest.is_none());
    let mut doc = finished.project.document;
    doc.items[0]
        .extra
        .insert("locator".into(), json!("Table 7"));
    let p = s
        .save_document(id.clone(), finished.project.revision, doc)
        .unwrap();
    let old = compare().digest.unwrap();
    let mut doc = p.document;
    doc.items[0].updated = "2026-12-01T00:00:00Z".into();
    s.save_document(id.clone(), p.revision, doc).unwrap();
    let new = compare().digest.unwrap();
    assert_ne!(old, new);
    assert!(s
        .promote_result(id.clone(), run.clone(), task.clone(), Some(old))
        .is_err());
    let result = s.promote_result(id, run, task, Some(new)).unwrap();
    assert!(result.run.attempts[0].finding_id.is_some());
}
