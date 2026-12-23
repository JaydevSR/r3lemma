use super::records::{Document, Item, Link};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;

fn field(value: &Value, name: &str) -> Result<(), String> {
    value[name]
        .as_str()
        .map(|_| ())
        .ok_or_else(|| format!("Invalid review field {name}."))
}
fn assessment(value: &Value, owner: &str) -> Result<(), String> {
    for name in ["claim", "assumptions", "limits"] {
        field(value, name)?;
    }
    let mut ids = HashSet::new();
    for input in value["inputs"]
        .as_array()
        .ok_or("Invalid confirmed inputs.")?
    {
        for name in [
            "id", "source", "title", "revision", "recorded", "locator", "quote",
        ] {
            field(input, name)?;
        }
        let id = input["id"].as_str().unwrap();
        let source = input["source"].as_str().unwrap();
        if input
            .get("fileVersion")
            .is_some_and(|v| v.as_str().is_none_or(|s| s.trim().is_empty()))
        {
            return Err("Invalid evidence file version.".into());
        }
        if source == owner || source.trim().is_empty() || id.is_empty() || !ids.insert(id) {
            return Err("Invalid dependency.".into());
        }
        if let Some(link) = input.get("link") {
            let l = Link::deserialize(link).map_err(|_| "Invalid recorded relationship.")?;
            if !(l.from == owner && l.to == source || l.to == owner && l.from == source) {
                return Err("The relationship does not connect these items.".into());
            }
        }
    }
    Ok(())
}

pub(super) fn validate(item: &Item) -> Result<(), String> {
    if let Some(edits) = item.extra.get("passageEdits") {
        let mut ids = HashSet::new();
        for edit in edits.as_array().ok_or("Invalid passage edits.")? {
            field(edit, "text")?;
            let id = edit["id"].as_str().ok_or("Invalid passage ID.")?;
            if id.is_empty() || !ids.insert(id) {
                return Err("Invalid passage ID.".into());
            }
        }
    }
    if let Some(ids) = item.extra.get("dismissedAnswers") {
        if !ids
            .as_array()
            .is_some_and(|v| v.iter().all(|d| d.as_str().is_some_and(|s| s.len() == 64)))
        {
            return Err("Invalid answer reminder.".into());
        }
    }
    if let Some(value) = item.extra.get("assessment") {
        assessment(value, &item.id)?;
    }
    if let Some(log) = item.extra.get("reviewLog") {
        let mut ids = HashSet::new();
        for event in log.as_array().ok_or("Invalid review history.")? {
            for name in [
                "id",
                "issue",
                "subject",
                "reason",
                "evidence",
                "correction",
                "passage",
                "created",
                "action",
            ] {
                field(event, name)?;
            }
            if !ids.insert(event["id"].as_str().unwrap())
                || !matches!(
                    event["action"].as_str(),
                    Some(
                        "Objection"
                            | "Keep wording"
                            | "Needs revision"
                            | "Keep historical"
                            | "Confirm correction"
                            | "Sign off"
                            | "Reopen"
                    )
                )
            {
                return Err("Invalid review decision.".into());
            }
            if event.get("wording").is_some() {
                field(event, "wording")?;
            }
            if let Some(citation) = event.get("citation") {
                for name in ["run", "task", "review", "excerpt", "answer"] {
                    field(citation, name)?;
                }
            }
        }
    }
    for event in &item.history {
        if let Some(value) = event.extra.get("assessment") {
            assessment(value, &item.id)?;
        }
    }
    Ok(())
}

// Missing historical inputs remain readable. Only newly confirmed inputs
// must exist in the same project and match the reviewed version.
pub(super) fn changes(old: &Document, new: &Document) -> Result<(), String> {
    for item in &new.items {
        let previous = old.items.iter().find(|i| i.id == item.id);
        if let Some(events) = previous
            .and_then(|i| i.extra.get("reviewLog"))
            .and_then(Value::as_array)
        {
            if !item
                .extra
                .get("reviewLog")
                .and_then(Value::as_array)
                .is_some_and(|next| next.starts_with(events))
            {
                return Err("Saved review history cannot be rewritten.".into());
            }
        }
        let Some(value) = item.extra.get("assessment") else {
            continue;
        };
        let prior = old
            .items
            .iter()
            .find(|i| i.id == item.id)
            .and_then(|i| i.extra.get("assessment"))
            .and_then(|a| a["inputs"].as_array());
        for d in value["inputs"].as_array().ok_or("Invalid inputs.")? {
            if prior.is_some_and(|p| p.contains(d)) {
                continue;
            }
            let source = new
                .items
                .iter()
                .find(|i| d["source"] == i.id)
                .ok_or("Choose a source in this project.")?;
            if d["revision"] != source.updated
                || d.get("link")
                    .is_some_and(|l| !new.links.iter().any(|link| serde_json::json!(link) == *l))
            {
                return Err("The source changed. Review it again.".into());
            }
        }
    }
    Ok(())
}

#[test]
fn saved_evidence_roundtrip_and_validation() {
    let doc = super::record_tests::review_fixture();
    let mut data = serde_json::json!(doc);
    let d = serde_json::json!({"id":"edge","source":doc.items[2].id,"revision":doc.items[2].updated,"recorded":"old","locator":"page 2","quote":"passage","title":"Paper"});
    data["items"][1]["assessment"] =
        serde_json::json!({"claim":"claim","assumptions":"assumption","limits":"","inputs":[d]});
    let current: Document = serde_json::from_value(data.clone()).unwrap();
    current.validate().unwrap();
    changes(&doc, &current).unwrap();
    assert_eq!(serde_json::json!(current), data);
    data["items"][1]["assessment"]["inputs"][0]["source"] = "foreign".into();
    assert!(changes(&doc, &serde_json::from_value(data).unwrap()).is_err());
}

#[test]
fn current_passage_wording_roundtrips_with_immutable_decisions() {
    let doc = super::record_tests::review_fixture();
    let mut data = serde_json::json!(doc);
    data["items"][1]["passageEdits"] = serde_json::json!([
        {"id":"p1","text":"Revised claim."},
        {"id":"p2","text":""}
    ]);
    data["items"][1]["reviewLog"] = serde_json::json!([{
        "id":"a","issue":"c","action":"Confirm correction","subject":"section",
        "wording":"Revised claim.","created":"today","reason":"Compared inputs",
        "passage":"p1","evidence":"","correction":"Revised claim."
    }]);
    let current: Document = serde_json::from_value(data.clone()).unwrap();
    current.validate().unwrap();
    assert_eq!(serde_json::json!(current), data);
    data["items"][1]["reviewLog"][0]["wording"] = "Changed silently.".into();
    assert!(changes(&current, &serde_json::from_value(data.clone()).unwrap()).is_err());
    data["items"][1]["passageEdits"][0]["text"] = false.into();
    let invalid: Document = serde_json::from_value(data).unwrap();
    assert!(invalid.validate().is_err());
}
