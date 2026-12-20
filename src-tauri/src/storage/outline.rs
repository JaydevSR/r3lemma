//! A proposal has no project identity, run state, findings or arbitrary item
//! metadata. Only the researcher's supplied excerpts can become source items.
use super::records::{Comment, Document, Entry, Item, Link, Task};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Outline {
    pub sections: Vec<DraftSection>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftSection {
    pub id: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub parent_id: Option<String>,
    pub title: String,
    pub purpose: String,
    pub hypothesis: String,
    pub question: String,
    pub source_ids: Vec<String>,
    pub tasks: Vec<DraftTask>,
    #[serde(default)]
    pub comment: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftTask {
    pub id: String,
    pub title: String,
    pub details: String,
    #[serde(default)]
    pub comment: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Excerpt {
    pub id: String,
    pub title: String,
    pub text: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locator: Option<String>,
}

fn uid() -> String {
    Uuid::new_v4().to_string()
}

pub(super) fn item(id: &str, title: &str, kind: &str, updated: &str) -> Item {
    Item {
        id: id.into(),
        title: title.into(),
        kind: kind.into(),
        parent_id: None,
        status: if kind == "Section" {
            "Open"
        } else {
            "In review"
        }
        .into(),
        objective: String::new(),
        summary: String::new(),
        guidance: String::new(),
        updated: updated.into(),
        tasks: vec![],
        comments: vec![],
        history: vec![],
        context_ids: None,
        extra: Default::default(),
    }
}

fn annotate(section: &mut Item, body: &str, task: Option<&DraftTask>) {
    if body.trim().is_empty() {
        return;
    }
    // Match the inspector's anchors so the quote can be located after edits.
    let mut source = json!({"itemId":section.id, "revision":section.updated, "field":"general"});
    let (anchor, quote) = if let Some(task) = task {
        source["field"] = json!("taskTitle");
        source["taskId"] = json!(task.id);
        source["line"] = json!(1);
        (format!("Task · {}", task.title), task.title.clone())
    } else {
        ("General".into(), section.title.clone())
    };
    section.comments.push(Comment {
        entry: Entry {
            id: uid(),
            created: section.updated.clone(),
            body: body.into(),
            extra: [("source".into(), source)].into_iter().collect(),
        },
        anchor,
        quote,
        kind: "instruction".into(),
        resolved: false,
    });
}

fn section_item(section: &DraftSection, updated: &str) -> Result<Item, String> {
    if section.title.trim().is_empty()
        || section.title.contains(['\n', '\r'])
        || section.purpose.trim().is_empty()
    {
        return Err("Give every section a title and a purpose.".into());
    }
    let mut record = item(&section.id, &section.title, "Section", updated);
    record.parent_id.clone_from(&section.parent_id);
    record.objective.clone_from(&section.purpose);
    record.summary = [
        ("Hypothesis", &section.hypothesis),
        ("Open question", &section.question),
    ]
    .into_iter()
    .filter(|(_, text)| !text.trim().is_empty())
    .map(|(label, text)| format!("{label} — {text}"))
    .collect::<Vec<_>>()
    .join("\n");
    annotate(&mut record, &section.comment, None);
    for task in &section.tasks {
        if task.title.trim().is_empty() || task.title.contains(['\n', '\r']) {
            return Err("Give every proposed task a single-line title.".into());
        }
        record.tasks.push(Task {
            id: task.id.clone(),
            title: task.title.clone(),
            details: task.details.clone(),
            depth: "Quick assessment".into(),
            selected: false,
            done: false,
            result: None,
            extra: Default::default(),
        });
        annotate(&mut record, &task.comment, Some(task));
    }
    Ok(record)
}

pub(super) fn source_index(sources: &[Excerpt]) -> Result<HashMap<&str, &Excerpt>, String> {
    let mut available = HashMap::new();
    for source in sources {
        if source.id.trim().is_empty()
            || source.id.contains(char::is_control)
            || available.insert(source.id.as_str(), source).is_some()
            || !matches!(source.kind.as_str(), "Note" | "Reference")
            || source.title.trim().is_empty()
            || source.text.trim().is_empty()
        {
            return Err(
                "Each source needs a unique ID, a supported type, a title and an excerpt.".into(),
            );
        }
    }
    Ok(available)
}

pub fn document(outline: &Outline, sources: &[Excerpt]) -> Result<Document, String> {
    let root = outline
        .sections
        .iter()
        .find(|s| s.parent_id.is_none())
        .ok_or("The outline needs one root. Check for a cycle or missing parent.")?;
    let mut doc = Document::new(root.title.clone(), root.purpose.clone());
    doc.items.clear();
    let available = source_index(sources)?;
    // The skill uses a single ID namespace, including unlinked sources.
    let mut ids = HashSet::new();
    let mut linked = HashSet::new();
    for section in &outline.sections {
        for id in std::iter::once(&section.id).chain(section.tasks.iter().map(|t| &t.id)) {
            if id.trim().is_empty()
                || id.contains(char::is_control)
                || available.contains_key(id.as_str())
                || !ids.insert(id)
            {
                return Err(
                    "Use unique section and task IDs distinct from the supplied source IDs.".into(),
                );
            }
        }
        doc.items.push(section_item(section, &doc.updated)?);
        for id in &section.source_ids {
            let source = available
                .get(id.as_str())
                .ok_or("The outline names a source outside the reviewed brief.")?;
            linked.insert(id);
            doc.links.push(Link {
                id: uid(),
                from: section.id.clone(),
                to: id.clone(),
                label: if source.kind == "Reference" {
                    "Cites"
                } else {
                    "Uses"
                }
                .into(),
                locator: source.locator.clone(),
            });
        }
    }
    for source in sources.iter().filter(|s| linked.contains(&s.id)) {
        let mut record = item(&source.id, &source.title, &source.kind, &doc.updated);
        record.summary.clone_from(&source.text);
        doc.items.push(record);
    }
    // Use the same tree, identity and relationship invariants as import and save.
    doc.validate()?;
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (Outline, Vec<Excerpt>) {
        let outline = serde_json::from_value(json!({"sections":[
            {"id":"root","parentId":null,"title":"Size","purpose":"Does size matter?",
             "hypothesis":"","question":"","sourceIds":["note"],"tasks":[]},
            {"id":"design","parentId":"root","title":"Study design","purpose":"Separate the inputs",
             "hypothesis":"Time step may matter.","question":"Can we hold it fixed?",
             "sourceIds":["note","paper"],"comment":"Check the design.",
             "tasks":[{"id":"compare","title":"Compare two sizes","details":"Hold h fixed.",
                       "comment":"Explain the choice of h."}]}
        ]}))
        .unwrap();
        let sources = serde_json::from_value(json!([
            {"id":"note","kind":"Note","title":"Observations","text":"L and h both changed."},
            {"id":"paper","kind":"Reference","title":"Methods","text":"Supplied passage."},
            {"id":"unused","kind":"Note","title":"Other","text":"Not chosen in the outline."}
        ]))
        .unwrap();
        (outline, sources)
    }

    #[test]
    fn only_reviewed_links_proposals_and_anchored_comments_survive_reopening() {
        let (outline, sources) = fixture();
        let doc = document(&outline, &sources).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let store = super::super::Storage::new(tmp.path().join("registry"));
        let saved = store
            .install(tmp.path().to_str().unwrap().into(), doc)
            .unwrap();
        let doc = store.open(saved.document.id).unwrap().document;
        assert_eq!(doc.title, "Size");
        assert_eq!(doc.root().objective, "Does size matter?");
        assert_eq!(doc.items.len(), 4);
        assert_eq!(doc.links.len(), 3);
        assert_eq!(doc.links[0].label, "Uses");
        assert_eq!(doc.links[2].label, "Cites");
        assert_eq!(doc.links[2].to, "paper");
        assert_eq!(doc.items[3].kind, "Reference");
        assert_eq!(doc.items[3].status, "In review");
        assert_eq!(doc.items[3].summary, "Supplied passage.");
        assert!(doc.items[3].extra.is_empty());
        let section = &doc.items[1];
        assert_eq!(section.status, "Open");
        assert_eq!(
            section.summary,
            "Hypothesis — Time step may matter.\nOpen question — Can we hold it fixed?"
        );
        let task = &section.tasks[0];
        assert!(!task.selected && !task.done && task.result.is_none());
        assert_eq!(task.depth, "Quick assessment");
        assert_eq!(section.comments[0].quote, section.title);
        let note = &section.comments[1];
        assert!(!note.resolved && note.kind == "instruction");
        assert_eq!(note.quote, task.title);
        assert_eq!(
            note.entry.extra["source"],
            json!({
                "itemId":"design","revision":section.updated,"field":"taskTitle","line":1,"taskId":"compare"
            })
        );
    }

    #[test]
    fn root_alone_is_valid_and_untrusted_fields_are_rejected() {
        let (mut outline, _) = fixture();
        let mut raw = json!(outline);
        raw["sections"][1]["tasks"][0]["selected"] = json!(true);
        assert!(serde_json::from_value::<Outline>(raw).is_err());
        let mut raw = json!(outline);
        raw["sections"][0]["kind"] = json!("Result");
        assert!(serde_json::from_value::<Outline>(raw).is_err());
        outline.sections.truncate(1);
        outline.sections[0].source_ids.clear();
        let doc = document(&outline, &[]).unwrap();
        assert_eq!(doc.items.len(), 1);
        assert!(doc.links.is_empty());
    }

    #[test]
    fn rejects_disconnected_trees_bad_identities_and_invented_or_duplicate_links() {
        let (outline, sources) = fixture();
        for parent in [None, Some("design"), Some("absent"), Some("note")] {
            let mut bad = outline.clone();
            bad.sections[1].parent_id = parent.map(String::from);
            assert!(document(&bad, &sources).is_err());
        }
        for id in ["root", "note", "unused", "compare", ""] {
            let mut bad = outline.clone();
            bad.sections[1].id = id.into();
            assert!(document(&bad, &sources).is_err());
        }
        for id in ["note", "invented", "root"] {
            let mut bad = outline.clone();
            bad.sections[0].source_ids.push(id.into());
            assert!(document(&bad, &sources).is_err());
        }
        let mut bad = outline.clone();
        bad.sections[0].tasks = outline.sections[1].tasks.clone();
        assert!(document(&bad, &sources).is_err());
        let mut bad = sources.clone();
        bad[1].kind = "Result".into();
        assert!(document(&outline, &bad).is_err());
        assert!(document(&outline, &[sources[0].clone(), sources[0].clone()]).is_err());
    }
}
