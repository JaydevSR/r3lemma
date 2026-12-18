//! Simulated rework replies and their validated application to one item.
//! A reply follows the provider schema: title, summary, objective, guidance,
//! addressedCommentIds, reviewNote and tasks. Every other field is protected.
use super::records::{now, Comment, Entry, Item};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use uuid::Uuid;

const KEYS: [&str; 7] = [
    "title",
    "summary",
    "objective",
    "guidance",
    "addressedCommentIds",
    "reviewNote",
    "tasks",
];

/// The editable field an instruction concerns, with its task. None means the
/// researcher controls the target (status, depth, links, results, metadata...).
fn target(note: &Comment) -> Option<(&str, Option<&str>)> {
    let source = note.entry.extra.get("source");
    let field = match source.and_then(|s| s["field"].as_str()) {
        Some(field) => field,
        // Legacy comments carry display names only. Unknown names stay open.
        None => match note.anchor.split(" · line ").next().unwrap_or_default() {
            "General" => "general",
            "Title" => "title",
            "Objective" => "objective",
            "Current understanding" => "summary",
            "Guidance" => "guidance",
            _ => return None,
        },
    };
    matches!(
        field,
        "general" | "title" | "objective" | "summary" | "guidance" | "taskTitle" | "details"
    )
    .then(|| (field, source.and_then(|s| s["taskId"].as_str())))
}

fn open(item: &Item) -> impl Iterator<Item = &Comment> {
    item.comments
        .iter()
        .filter(|c| c.kind == "instruction" && !c.resolved)
}

/// Deterministic stand-in for a provider. It reads only the visible wording and
/// open instructions of this item and marks every revision as simulated.
pub(super) fn simulate(item: &Item, scenario: &str) -> Value {
    let notes: Vec<&Comment> = open(item).collect();
    if scenario == "malformed" {
        let first = notes.first().map_or("missing", |c| c.entry.id.as_str());
        return json!({
            "title": null, "summary": item.summary, "objective": null, "guidance": null,
            "addressedCommentIds": [first, first, "invented-instruction"],
            "reviewNote": "Simulated malformed reply.",
            "tasks": [{ "id": "invented-task", "title": "Invented task", "details": "" }],
        });
    }
    let limit = match scenario {
        "partial" => 1,
        _ => usize::MAX,
    };
    let (mut title, mut objective, mut summary, mut guidance) = (
        item.title.clone(),
        item.objective.clone(),
        item.summary.clone(),
        item.guidance.clone(),
    );
    let mut tasks: Vec<(String, String, String)> = item
        .tasks
        .iter()
        .map(|t| (t.id.clone(), t.title.clone(), t.details.clone()))
        .collect();
    let (mut addressed, mut skipped, mut protected) = (vec![], 0, 0);
    for note in notes {
        let Some((field, task)) = target(note) else {
            protected += 1;
            continue;
        };
        if addressed.len() >= limit {
            skipped += 1;
            continue;
        }
        // A no-op reply acknowledges instructions without editing anything.
        if scenario != "noop" {
            let body = note
                .entry
                .body
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            let line = note
                .entry
                .extra
                .get("source")
                .and_then(|s| s["line"].as_u64());
            let edit = |text: &str| revise(text, &note.quote, line, &body);
            match field {
                "title" => title = format!("{title} · revised"),
                "objective" => objective = edit(&objective),
                "general" | "summary" => summary = edit(&summary),
                "guidance" => guidance = edit(&guidance),
                _ => {
                    let found = task.and_then(|id| tasks.iter_mut().find(|t| t.0 == id));
                    let Some(t) = found else {
                        skipped += 1;
                        continue;
                    };
                    if field == "taskTitle" {
                        t.1 = format!("{} · revised", t.1);
                    } else {
                        t.2 = edit(&t.2);
                    }
                }
            }
        }
        addressed.push(note.entry.id.clone());
    }
    let mut note = vec![];
    if scenario == "noop" {
        note.push("Simulated reply made no edits.".to_string());
    }
    if skipped > 0 {
        note.push(format!(
            "{skipped} instruction(s) were not handled in this reply."
        ));
    }
    if protected > 0 {
        note.push(format!(
            "{protected} instruction(s) concern fields only the researcher can change."
        ));
    }
    let changed = |new: String, old: &str| (new != old).then_some(new);
    let edits: Vec<Value> = tasks
        .iter()
        .zip(&item.tasks)
        .filter(|(new, old)| new.1 != old.title || new.2 != old.details)
        .map(|(t, _)| json!({ "id": t.0, "title": t.1, "details": t.2 }))
        .collect();
    json!({
        "title": changed(title, &item.title),
        "summary": summary,
        "objective": changed(objective, &item.objective),
        "guidance": changed(guidance, &item.guidance),
        "addressedCommentIds": addressed,
        "reviewNote": (!note.is_empty()).then(|| note.join(" ")),
        "tasks": edits,
    })
}

/// Revise the quoted line where it can still be found, otherwise append.
fn revise(text: &str, quote: &str, line: Option<u64>, body: &str) -> String {
    let revision = format!("Simulated revision: {body}");
    if !quote.is_empty() {
        let mut rows: Vec<&str> = text.split('\n').collect();
        let at = line
            .and_then(|n| usize::try_from(n).ok()?.checked_sub(1))
            .filter(|&i| rows.get(i).map(|r| r.trim_end_matches('\r')) == Some(quote))
            .or_else(|| {
                let hits: Vec<usize> = (0..rows.len())
                    .filter(|&i| rows[i].trim_end_matches('\r') == quote)
                    .collect();
                (hits.len() == 1).then(|| hits[0])
            });
        if let Some(i) = at {
            let replaced = format!("{quote} ({revision})");
            rows[i] = &replaced;
            return rows.join("\n");
        }
    }
    if text.is_empty() {
        revision
    } else {
        format!("{text}\n{revision}")
    }
}

fn text(reply: &Map<String, Value>, key: &str, max: usize) -> Result<Option<String>, String> {
    match reply.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.chars().count() <= max => Ok(Some(s.clone())),
        Some(_) => Err(format!("The rework reply has an invalid {key}.")),
    }
}

fn line(value: Option<String>, what: &str) -> Result<Option<String>, String> {
    match value {
        Some(s) if s.trim().is_empty() || s.contains(['\n', '\r']) => {
            Err(format!("The rework reply has an invalid {what}."))
        }
        other => Ok(other),
    }
}

/// Apply a validated reply. On error the item is left untouched.
pub(super) fn apply(item: &mut Item, reply: &Value) -> Result<String, String> {
    let reply = reply
        .as_object()
        .ok_or("The rework reply is not a structured object.")?;
    if let Some(key) = reply.keys().find(|k| !KEYS.contains(&k.as_str())) {
        return Err(format!(
            "The rework reply tried to change “{key}”, which only the researcher can change."
        ));
    }
    let title = line(text(reply, "title", 2_000)?, "title")?;
    let summary = text(reply, "summary", 100_000)?.ok_or("The rework reply has no summary.")?;
    let objective = text(reply, "objective", 100_000)?;
    let guidance = text(reply, "guidance", 100_000)?;
    let review = text(reply, "reviewNote", 20_000)?.filter(|n| !n.trim().is_empty());

    let open_ids: HashSet<&str> = open(item).map(|c| c.entry.id.as_str()).collect();
    let mut addressed = HashSet::new();
    for id in reply
        .get("addressedCommentIds")
        .and_then(Value::as_array)
        .ok_or("The rework reply has no list of addressed instructions.")?
    {
        let id = id.as_str().unwrap_or_default();
        if !open_ids.contains(id) || !addressed.insert(id.to_string()) {
            return Err(format!(
                "The rework reply named an unknown or repeated instruction “{id}”."
            ));
        }
    }
    let mut edits = vec![];
    let mut seen = HashSet::new();
    for task in reply
        .get("tasks")
        .and_then(Value::as_array)
        .ok_or("The rework reply has no task list.")?
    {
        let fields = task.as_object().filter(|t| {
            t.len() == 3
                && ["id", "title", "details"]
                    .iter()
                    .all(|k| t.contains_key(*k))
        });
        let fields = fields.ok_or("The rework reply has an invalid task.")?;
        let id = fields["id"].as_str().unwrap_or_default();
        if !item.tasks.iter().any(|t| t.id == id) || !seen.insert(id) {
            return Err(format!(
                "The rework reply named an unknown or repeated task “{id}”."
            ));
        }
        let title = line(text(fields, "title", 2_000)?, "task title")?
            .ok_or("The rework reply has an invalid task title.")?;
        let details =
            text(fields, "details", 50_000)?.ok_or("The rework reply has invalid task details.")?;
        edits.push((id.to_string(), title, details));
    }

    // Validated. Apply edits that change something and keep the previous wording.
    let mut previous = vec![];
    let mut fields = vec![];
    for (name, label, value) in [
        ("title", "title", title),
        ("objective", "objective", objective),
        ("summary", "understanding", Some(summary)),
        ("guidance", "guidance", guidance),
    ] {
        let slot = match name {
            "title" => &mut item.title,
            "objective" => &mut item.objective,
            "summary" => &mut item.summary,
            _ => &mut item.guidance,
        };
        if let Some(value) = value.filter(|v| *v != *slot) {
            let old = if slot.is_empty() {
                "(empty)"
            } else {
                slot.as_str()
            };
            previous.push(format!("Previous {label} — {old}"));
            *slot = value;
            fields.push(name);
        }
    }
    let mut changed_tasks = HashSet::new();
    for (id, title, details) in edits {
        let task = item.tasks.iter_mut().find(|t| t.id == id).unwrap();
        if task.title != title || task.details != details {
            previous.push(format!("Previous task — {}\n{}", task.title, task.details));
            if task.title != title {
                task.title = title;
                changed_tasks.insert((id.clone(), "taskTitle"));
            }
            if task.details != details {
                task.details = details;
                changed_tasks.insert((id, "details"));
            }
        }
    }

    // Resolve an acknowledged instruction only when its own field changed.
    let resolve: Vec<String> = item
        .comments
        .iter()
        .filter(|c| addressed.contains(&c.entry.id))
        .filter(|c| match target(c) {
            None => false,
            Some(("general", _)) => !previous.is_empty(),
            Some((field @ ("taskTitle" | "details"), Some(id))) => {
                changed_tasks.contains(&(id.to_owned(), field))
            }
            Some((field, _)) => fields.contains(&field),
        })
        .map(|c| c.entry.id.clone())
        .collect();
    let mut anchors = vec![];
    for note in &mut item.comments {
        if resolve.contains(&note.entry.id) {
            note.resolved = true;
            anchors.push(note.anchor.clone());
        }
    }
    let remaining = open(item).count();

    let mut body = vec![if previous.is_empty() {
        "Rework returned no changes. Instructions remain open.".to_string()
    } else {
        "Reworked from instructions".to_string()
    }];
    body.extend(review.map(|n| format!("Review note — {n}")));
    if !anchors.is_empty() {
        body.push(format!("Resolved — {}", anchors.join(", ")));
    }
    if remaining > 0 {
        body.push(format!("Still open — {remaining} instruction(s)"));
    }
    let edited = previous.len();
    body.extend(previous);
    item.history.insert(
        0,
        Entry {
            id: Uuid::new_v4().to_string(),
            created: now(),
            body: body.join("\n"),
            extra: Map::new(),
        },
    );
    Ok(if edited == 0 {
        format!("No changes. {remaining} instruction(s) remain open.")
    } else {
        format!(
            "Revised {edited} field(s). Resolved {} instruction(s); {remaining} remain open.",
            anchors.len()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, anchor: &str, quote: &str, source: Value) -> Value {
        json!({ "id": id, "created": "t", "body": format!("Fix {id}."), "anchor": anchor,
            "quote": quote, "resolved": false, "kind": "instruction", "source": source })
    }

    fn item() -> Item {
        let src = |field: &str, extra: Value| {
            let mut s = json!({ "itemId": "a", "field": field, "revision": "r" });
            s.as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            s
        };
        serde_json::from_value(json!({
            "id": "a", "title": "Initial data", "kind": "Section", "parentId": "root",
            "status": "Complete", "objective": "What could the runs establish?",
            "summary": "First line.\nSecond line.", "guidance": "", "updated": "u",
            "tasks": [
                { "id": "t1", "title": "Check", "details": "Check size.", "depth": "Detailed analysis",
                  "selected": true, "done": false, "result": "Prior notes" },
                { "id": "t2", "title": "Other", "details": "", "depth": "Quick assessment",
                  "selected": false, "done": false },
            ],
            "comments": [
                note("s", "Current understanding · line 2", "Second line.", src("summary", json!({ "line": 2 }))),
                note("g", "General", "", Value::Null),
                note("d", "Task · Check · Details", "", src("details", json!({ "taskId": "t1", "line": 1 }))),
                note("p", "Status", "Complete", src("status", json!({}))),
                { "id": "i", "created": "t", "body": "Use L.", "anchor": "General", "quote": "",
                  "resolved": false, "kind": "information" },
                { "id": "r", "created": "t", "body": "Done.", "anchor": "General", "quote": "",
                  "resolved": true, "kind": "instruction" },
            ],
            "history": [],
            "contextIds": ["x"],
        }))
        .unwrap()
    }

    fn open_ids(item: &Item) -> Vec<&str> {
        open(item).map(|c| c.entry.id.as_str()).collect()
    }

    fn protected(item: &Item) -> Value {
        let mut v = json!(item);
        for key in [
            "title",
            "objective",
            "summary",
            "guidance",
            "history",
            "comments",
        ] {
            v.as_object_mut().unwrap().remove(key);
        }
        for task in v["tasks"].as_array_mut().unwrap() {
            task.as_object_mut().unwrap().remove("title");
            task.as_object_mut().unwrap().remove("details");
        }
        v
    }

    #[test]
    fn normal_revises_anchored_text_and_keeps_protected_fields() {
        let mut it = item();
        let before = protected(&it);
        let reply = simulate(&it, "normal");
        assert_eq!(reply, simulate(&it, "delayed"));
        assert_eq!(reply["addressedCommentIds"], json!(["s", "g", "d"]));
        let outcome = apply(&mut it, &reply).unwrap();
        assert!(outcome.contains("Resolved 3"), "{outcome}");
        assert_eq!(
            it.summary,
            "First line.\nSecond line. (Simulated revision: Fix s.)\nSimulated revision: Fix g."
        );
        assert_eq!(
            it.tasks[0].details,
            "Check size.\nSimulated revision: Fix d."
        );
        assert_eq!(open_ids(&it), ["p"]);
        assert_eq!(protected(&it), before);
        let history = &it.history[0].body;
        assert!(history.contains("Previous understanding — First line.\nSecond line."));
        assert!(history.contains("Previous task — Check\nCheck size."));
        assert!(history.contains("only the researcher can change"));
    }

    #[test]
    fn partial_and_noop_leave_feedback_open() {
        let mut it = item();
        let reply = simulate(&it, "partial");
        apply(&mut it, &reply).unwrap();
        assert_eq!(open_ids(&it), ["g", "d", "p"]);
        assert!(it.history[0].body.contains("not handled"));

        let mut it = item();
        let reply = simulate(&it, "noop");
        assert_eq!(reply["addressedCommentIds"], json!(["s", "g", "d"]));
        let outcome = apply(&mut it, &reply).unwrap();
        assert_eq!(outcome, "No changes. 4 instruction(s) remain open.");
        assert_eq!(open_ids(&it), ["s", "g", "d", "p"]);
        assert!(it.history[0].body.starts_with("Rework returned no changes"));
    }

    #[test]
    fn protected_only_instructions_change_nothing() {
        let mut it = item();
        it.comments.retain(|c| c.entry.id == "p");
        let reply = simulate(&it, "normal");
        assert_eq!(reply["addressedCommentIds"], json!([]));
        apply(&mut it, &reply).unwrap();
        assert_eq!(open_ids(&it), ["p"]);
        assert_eq!(it.summary, "First line.\nSecond line.");
    }

    #[test]
    fn resolves_only_instructions_whose_field_changed() {
        let mut it = item();
        let reply = json!({ "summary": "Rewritten.", "addressedCommentIds": ["s", "d", "p"],
                    "tasks": [{"id":"t1", "title":"New title", "details":"Check size."}] });
        apply(&mut it, &reply).unwrap();
        assert_eq!(open_ids(&it), ["g", "d", "p"]);
    }

    #[test]
    fn invalid_replies_leave_the_item_unchanged() {
        let base = json!(item());
        let ok = |patch: Value| {
            let mut reply = json!({ "summary": "New.", "addressedCommentIds": [], "tasks": [] });
            reply
                .as_object_mut()
                .unwrap()
                .extend(patch.as_object().unwrap().clone());
            reply
        };
        let cases = [
            simulate(&item(), "malformed"),
            json!("text"),
            ok(json!({ "status": "Open" })),
            ok(json!({ "addressedCommentIds": ["s", "s"] })),
            ok(json!({ "addressedCommentIds": ["i"] })),
            ok(json!({ "addressedCommentIds": ["r"] })),
            ok(json!({ "addressedCommentIds": [3] })),
            ok(json!({ "tasks": [{ "id": "zz", "title": "x", "details": "" }] })),
            ok(
                json!({ "tasks": [{ "id": "t1", "title": "x", "details": "" }, { "id": "t1", "title": "y", "details": "" }] }),
            ),
            ok(
                json!({ "tasks": [{ "id": "t1", "title": "x", "details": "", "depth": "Quick assessment" }] }),
            ),
            ok(json!({ "tasks": [{ "id": "t1", "title": " ", "details": "" }] })),
            ok(json!({ "title": "Two\nlines" })),
            ok(json!({ "summary": null })),
            ok(json!({ "objective": 5 })),
        ];
        for reply in cases {
            let mut it = item();
            assert!(apply(&mut it, &reply).is_err(), "{reply}");
            assert_eq!(json!(it), base, "{reply}");
        }
    }

    #[test]
    fn revise_falls_back_to_appending() {
        assert_eq!(
            revise("a\nb", "b", Some(1), "x"),
            "a\nb (Simulated revision: x)"
        );
        assert_eq!(
            revise("b\nb", "b", None, "x"),
            "b\nb\nSimulated revision: x"
        );
        assert_eq!(revise("", "", Some(1), "x"), "Simulated revision: x");
    }
}
