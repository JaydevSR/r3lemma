use super::*;
use serde_json::{json, Value};
use tempfile::tempdir;

fn folder(tmp: &Path, name: &str) -> String {
    let path = tmp.join(name);
    fs::create_dir(&path).unwrap();
    path.to_str().unwrap().to_owned()
}

fn study(locator: &str) -> Value {
    let mut doc = json!(Document::new(
        "Finite-size study".into(),
        "Can size alone explain ΔQ(L,h)?".into()
    ));
    let mut section = doc["items"][0].clone();
    section["id"] = json!("s");
    section["parentId"] = json!("root");
    section["title"] = json!("Controlled runs");
    section["objective"] = json!("Measure the coupled effect");
    section["summary"] = json!("Joint variation");
    section["guidance"] = json!("Keep h fixed");
    section["contextIds"] = json!(["r"]);
    section["tasks"] = json!([{
        "id": "t", "title": "Check the endpoints", "details": "Recompute the first difference",
        "depth": "Detailed analysis", "selected": true, "done": false, "result": "Verified sign"
    }]);
    section["comments"] = json!([{
        "id": "c", "created": "2026-01-01", "body": "Clarify the variables",
        "anchor": "summary", "quote": "Joint variation", "resolved": false, "kind": "instruction"
    }]);
    section["history"] = json!([{"id":"h", "created":"2026-01-01", "body":"Earlier wording"}]);
    let mut reference = doc["items"][0].clone();
    reference["kind"] = json!("Reference");
    reference["id"] = json!("r");
    reference["title"] = json!("Factorial designs");
    reference["objective"] = json!("");
    reference["citation"] = json!("García, Experimental Methods");
    reference["year"] = json!("1986");
    doc["items"]
        .as_array_mut()
        .unwrap()
        .extend([section, reference]);
    doc["links"] = json!([{"id":"l", "from":"s", "to":"r", "label":"Cites", "locator":locator}]);
    doc
}

fn hits(storage: &Storage, id: &str, query: &str) -> Vec<Value> {
    storage
        .search(id.to_owned(), query.to_owned())
        .unwrap()
        .iter()
        .map(|hit| json!(hit))
        .collect()
}

#[test]
fn import_is_bound_to_the_preview_and_preserves_only_the_selected_records() {
    let tmp = tempdir().unwrap();
    let storage = Storage::new(tmp.path().join("registry"));
    let source = tmp
        .path()
        .join("workspace.json")
        .to_str()
        .unwrap()
        .to_owned();
    let target = folder(tmp.path(), "selected");
    let first = study("Appendix B");
    let mut second = study("Fig. 12(a)");
    let bytes = serde_json::to_vec(&json!({"projects": [first, second]})).unwrap();
    fs::write(&source, &bytes).unwrap();
    let previews = json!(storage.preview(source.clone()).unwrap());
    assert_eq!(previews[1]["sections"], 2);
    assert_eq!(previews[1]["evidence"], 1);
    assert_eq!(previews[1]["tasks"], 1);
    assert_eq!(previews[1]["links"], 1);
    let selection = previews[1]["digest"].as_str().unwrap().to_owned();
    fs::write(&source, first.to_string()).unwrap();
    assert!(storage
        .import(source.clone(), selection.clone(), target.clone())
        .is_err());
    assert!(storage.list().unwrap().is_empty());
    fs::write(&source, &bytes).unwrap();
    let project = storage.import(source.clone(), selection, target).unwrap();
    assert_eq!(storage.list().unwrap().len(), 1);
    assert_ne!(second["id"], project.document.id);
    second["id"] = json!(project.document.id);
    let export = tmp.path().join("copy.json").to_str().unwrap().to_owned();
    storage.export(project.location.id, export.clone()).unwrap();
    let exported: Value = serde_json::from_slice(&fs::read(export).unwrap()).unwrap();
    assert_eq!(exported, second);
    assert_eq!(fs::read(source).unwrap(), bytes);
}

#[test]
fn invalid_identifiers_cycles_and_links_never_register_or_write_a_database() {
    let tmp = tempdir().unwrap();
    let storage = Storage::new(tmp.path().join("registry"));
    let source = tmp.path().join("project.json").to_str().unwrap().to_owned();
    let target = folder(tmp.path(), "destination");
    for (pointer, replacement, expected) in [
        ("/items/1/id", "root", "duplicate"),
        ("/items/1/parentId", "s", "cycle"),
        ("/items/1/parentId", "unknown", "parent"),
        ("/links/0/to", "unknown", "broken link"),
        ("/items/1/contextIds/0", "unknown", "context"),
    ] {
        let mut doc = study("Fig. 12(a)");
        *doc.pointer_mut(pointer).unwrap() = json!(replacement);
        let bytes = serde_json::to_vec(&doc).unwrap();
        fs::write(&source, &bytes).unwrap();
        let preview = json!(storage.preview(source.clone()).unwrap());
        let digest = preview[0]["digest"].as_str().unwrap().to_owned();
        let error = storage
            .import(source.clone(), digest, target.clone())
            .unwrap_err();
        assert!(
            error.to_lowercase().contains(expected),
            "{pointer}: {error}"
        );
        assert_eq!(fs::read(&source).unwrap(), bytes);
        assert_eq!(fs::read_dir(&target).unwrap().count(), 0);
        assert!(storage.list().unwrap().is_empty());
    }
}

#[test]
fn search_is_scoped_to_one_project_and_handles_literal_scientific_notation() {
    let tmp = tempdir().unwrap();
    let storage = Storage::new(tmp.path().join("registry"));
    let install = |name, locator| {
        storage
            .install(
                folder(tmp.path(), name),
                serde_json::from_value(study(locator)).unwrap(),
            )
            .unwrap()
            .location
            .id
    };
    let first = install("one", "Fig. 12(a)");
    let second = install("two", "Appendix B");
    for (query, expected) in [
        ("finite-size", "root"),
        ("ΔQ(L,h)", "root"),
        ("coupled effect", "s"),
        ("Joint variation", "s"),
        ("Keep h fixed", "s"),
        ("Check the endp", "s"),
        ("first difference", "s"),
        ("Verified sign", "s"),
        ("Garcia", "r"),
        ("1986", "r"),
    ] {
        let found = hits(&storage, &first, query);
        assert_eq!(found.len(), 1, "{query}");
        assert_eq!(found[0]["id"], expected, "{query}");
    }
    let citation = hits(&storage, &first, "Fig. 12(a)");
    assert_eq!(citation[0]["kind"], "Section");
    assert_eq!(citation[0]["title"], "Controlled runs");
    assert!(citation[0]["excerpt"].as_str().unwrap().contains("Fig. 12"));
    assert!(hits(&storage, &second, "Fig. 12(a)").is_empty());
    assert!(hits(&storage, &first, "Appendix B").is_empty());
    assert_eq!(hits(&storage, &second, "Appendix B")[0]["id"], "s");
    for text in [
        "",
        "+ − §() *",
        "NEAR(ΔQ, 2)",
        "title:root OR *",
        "a\"b",
        "±0.001",
    ] {
        assert!(hits(&storage, &first, text).is_empty(), "{text}");
    }
}

#[test]
fn search_after_edit_rebuild_and_deletion_matches_the_reopened_records() {
    let tmp = tempdir().unwrap();
    let restart = || Storage::new(tmp.path().join("registry"));
    let storage = restart();
    let location = folder(tmp.path(), "study");
    let project = storage
        .install(
            location.clone(),
            serde_json::from_value(study("Appendix B")).unwrap(),
        )
        .unwrap();
    let id = project.location.id;
    let mut doc = project.document;
    doc.links[0].locator = Some("Table 27".into());
    let edited = storage
        .save_document(id.clone(), project.revision, doc)
        .unwrap();
    let storage = restart();
    assert!(hits(&storage, &id, "Appendix B").is_empty());
    assert_eq!(hits(&storage, &id, "Table 27")[0]["id"], "s");

    // Simulate a lost index. Rebuilding must leave the document and revision untouched.
    open_database(&location, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .unwrap()
        .execute_batch("DROP TABLE item_search")
        .unwrap();
    assert!(storage.search(id.clone(), "Table 27".into()).is_err());
    storage.rebuild_index(id.clone()).unwrap();
    let rebuilt = storage.open(id.clone()).unwrap();
    assert_eq!(rebuilt.revision, edited.revision);
    assert_eq!(json!(rebuilt.document), json!(edited.document));
    assert_eq!(hits(&storage, &id, "Table 27")[0]["id"], "s");
    let mut doc = rebuilt.document;
    doc.links.clear();
    doc.items.retain(|i| i.id != "s");
    storage
        .save_document(id.clone(), rebuilt.revision, doc)
        .unwrap();
    let storage = restart();
    for text in [
        "Table 27",
        "Appendix B",
        "Controlled runs",
        "first difference",
    ] {
        assert!(hits(&storage, &id, text).is_empty(), "{text}");
    }
    assert_eq!(hits(&storage, &id, "Garcia")[0]["id"], "r");
}

#[test]
fn v1_search_is_read_only_and_first_edit_migrates_with_the_original_revision() {
    let tmp = tempdir().unwrap();
    let registry = tmp.path().join("registry");
    let storage = Storage::new(registry.clone());
    let location = folder(tmp.path(), "legacy");
    let path = Path::new(&location).join(PROJECT_DB);
    let db = Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../../migrations/001_project.sql"))
        .unwrap();
    db.execute_batch(
        "INSERT INTO project VALUES (1, 'old', 'Pilot');
         INSERT INTO sections VALUES ('root', NULL, 'Pilot', 'Original question?', 7);",
    )
    .unwrap();
    drop(db);
    storage
        .registry()
        .unwrap()
        .execute(
            "INSERT INTO locations VALUES ('old','Pilot',?1)",
            [&location],
        )
        .unwrap();
    let before = fs::read(&path).unwrap();
    let original = storage.open("old".into()).unwrap();
    assert_eq!(original.question, "Original question?");
    assert_eq!(original.revision, 7);
    assert_eq!(hits(&storage, "old", "Original question")[0]["id"], "root");
    assert!(storage.save("old".into(), 6, "Stale edit".into()).is_err());
    assert_eq!(fs::read(&path).unwrap(), before);
    storage
        .save("old".into(), 7, "Updated question?".into())
        .unwrap();
    let reopened = Storage::new(registry);
    let project = reopened.open("old".into()).unwrap();
    assert_eq!(project.revision, 8);
    assert_eq!(project.document.root().id, "root");
    assert_eq!(project.document.root().title, "Pilot");
    assert_eq!(project.question, "Updated question?");
    assert!(json!(project.document.root().history)[0]["body"]
        .as_str()
        .unwrap()
        .contains("Original question?"));
    assert_eq!(hits(&reopened, "old", "Updated question")[0]["id"], "root");
    assert!(hits(&reopened, "old", "Original question").is_empty());
}

pub(super) fn review_fixture() -> Document {
    let mut doc = study("Appendix 7");
    let mut private = doc["items"][0].clone();
    private["id"] = json!("sibling");
    private["parentId"] = json!("root");
    private["title"] = json!("Private branch");
    private["summary"] = json!("Unrelated measurements");
    doc["items"].as_array_mut().unwrap().push(private);
    doc["items"][0]["guidance"] = json!("Use SI units");
    doc["items"][0]["summary"] = json!("Private scratch work");
    doc["items"][1]["tasks"]
        .as_array_mut()
        .unwrap()
        .push(json!({
            "id":"done", "title":"Already complete", "details":"Private follow-up",
            "depth":"Quick assessment", "selected":true, "done":true
        }));
    doc["items"][2]["filePath"] = json!("private/file.txt");
    doc["items"][1]["comments"].as_array_mut().unwrap().extend([
        json!({"id":"info","created":"2026","body":"Already in guidance","anchor":"General",
               "quote":"","kind":"information","resolved":false}),
        json!({"id":"closed","created":"2026","body":"Retired","anchor":"General",
               "quote":"","kind":"instruction","resolved":true}),
    ]);
    serde_json::from_value(doc).unwrap()
}

#[test]
fn preview_separates_assignment_worker_and_rework_material() {
    let tmp = tempdir().unwrap();
    let store = Storage::new(tmp.path().join("registry"));
    let project = store
        .install(folder(tmp.path(), "project"), review_fixture())
        .unwrap();
    let id = project.location.id;
    let read = |scope| {
        json!(store
            .work_preview(id.clone(), 1, scope, None, None)
            .unwrap())
    };
    let batch = read(WorkScope::Batch);
    let messages = batch["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2);
    let brief = messages[0]["text"].as_str().unwrap();
    let worker = messages[1]["text"].as_str().unwrap();
    for text in [brief, worker] {
        assert!(text.contains("Recompute the first difference"));
        assert!(text.contains("Detailed analysis"));
        for excluded in [
            "Private",
            "Already complete",
            "Earlier wording",
            "Clarify the variables",
            "Verified sign",
            "private/file.txt",
        ] {
            assert!(!text.contains(excluded), "{excluded}");
        }
    }
    for included in [
        "ΔQ(L,h)",
        "Use SI units",
        "Keep h fixed",
        "Joint variation",
        "García",
        "Appendix 7",
    ] {
        assert!(worker.contains(included));
        assert!(!brief.contains(included));
    }
    let task = read(WorkScope::Context {
        item_id: "s".into(),
        task_id: Some("t".into()),
    });
    assert_eq!(task["messages"][0], messages[1]);
    let rework = read(WorkScope::Rework {
        item_id: "s".into(),
    });
    let text = rework["messages"][0]["text"].as_str().unwrap();
    assert!(text.contains("“Joint variation”"));
    assert!(text.contains("Clarify the variables"));
    for excluded in [
        "Already in guidance",
        "Retired",
        "Verified sign",
        "Private branch",
    ] {
        assert!(!text.contains(excluded));
    }
    let mismatched = WorkScope::Context {
        item_id: "root".into(),
        task_id: Some("t".into()),
    };
    assert!(store
        .work_preview(id.clone(), 1, mismatched, None, None)
        .is_err());
}

#[test]
fn preview_validity_tracks_inputs_across_restarts_and_rejects_stale_saves() {
    let tmp = tempdir().unwrap();
    let restart = || Storage::new(tmp.path().join("registry"));
    let store = restart();
    let project = store
        .install(folder(tmp.path(), "project"), review_fixture())
        .unwrap();
    let id = project.location.id.clone();
    let read = |rev| {
        json!(restart()
            .work_preview(id.clone(), rev, WorkScope::Batch, None, None)
            .unwrap())
    };
    let save =
        |rev, digest| restart().work_preview(id.clone(), rev, WorkScope::Batch, None, Some(digest));
    let first = read(1);
    let digest = first["digest"].as_str().unwrap().to_owned();
    assert!(first["savedAt"].is_null());
    assert!(save(1, "wrong".into()).is_err());
    let saved = json!(save(1, digest.clone()).unwrap());
    assert_eq!(saved["current"], true);
    assert_eq!(read(1), saved);
    let mut doc = project.document;
    doc.items[3].summary = "Unrelated edits".into();
    doc.items[3].updated = "newer".into();
    doc.items[0].summary = "Another unrelated edit".into();
    doc.items[0].updated = "newer".into();
    let mut project = store.save_document(id.clone(), 1, doc).unwrap();
    assert_eq!(read(2), saved);
    assert!(save(1, digest.clone()).is_err());

    for change in 0..6 {
        let mut doc = project.document;
        match change {
            0 => doc.items[1].parent_id = Some("sibling".into()),
            1 => doc.items[3].guidance = "New ancestor advice".into(),
            2 => doc.items[2].updated = "new evidence revision".into(),
            3 => doc.items[2].summary = "Amended evidence".into(),
            4 => doc.links[0].locator = Some("Table 12".into()),
            _ => doc.links.clear(),
        }
        project = store
            .save_document(id.clone(), project.revision, doc)
            .unwrap();
        let rev = project.revision;
        let changed = read(rev);
        assert_eq!(changed["current"], false, "{change}");
        assert!(changed["savedAt"].is_string());
        assert!(save(rev, digest.clone()).is_err());
        if change == 5 {
            assert!(!changed["messages"][1]["text"]
                .as_str()
                .unwrap()
                .contains("Amended evidence"));
        }
        save(rev, changed["digest"].as_str().unwrap().into()).unwrap();
        assert_eq!(read(rev)["current"], true);
    }
    let mut doc = project.document;
    doc.items[1].tasks[0].selected = false;
    let updated = store
        .save_document(id.clone(), project.revision, doc)
        .unwrap();
    let empty = read(updated.revision);
    assert_eq!(empty["messages"], json!([]));
    assert!(save(updated.revision, empty["digest"].as_str().unwrap().into()).is_err());
}
