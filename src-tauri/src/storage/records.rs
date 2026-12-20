use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
use uuid::Uuid;

use super::search;

pub(super) fn now() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .expect("UTC timestamp")
}

// Match the browser export. Optional item-specific fields and annotation
// metadata travel with their original records, including on an unedited import.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Document {
    pub id: String,
    pub title: String,
    pub color: String,
    pub updated: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_run_id: Option<String>,
    pub items: Vec<Item>,
    pub links: Vec<Link>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub title: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub status: String,
    pub objective: String,
    pub summary: String,
    pub guidance: String,
    pub updated: String,
    pub tasks: Vec<Task>,
    pub comments: Vec<Comment>,
    pub history: Vec<Entry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_ids: Option<Vec<String>>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub details: String,
    pub depth: String,
    pub(super) selected: bool,
    pub(super) done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<String>,
    #[serde(flatten)]
    pub(super) extra: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Entry {
    pub(super) id: String,
    pub(super) created: String,
    pub(super) body: String,
    #[serde(flatten)]
    pub(super) extra: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Comment {
    #[serde(flatten)]
    pub(super) entry: Entry,
    pub(super) anchor: String,
    pub(super) quote: String,
    pub(super) resolved: bool,
    pub(super) kind: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locator: Option<String>,
}

impl Document {
    pub fn new(title: String, question: String) -> Self {
        let updated = now();
        let root = Item {
            id: "root".into(),
            title: title.clone(),
            kind: "Section".into(),
            parent_id: None,
            status: "Open".into(),
            objective: question,
            summary: String::new(),
            guidance: String::new(),
            updated: updated.clone(),
            tasks: vec![],
            comments: vec![],
            history: vec![],
            context_ids: None,
            extra: Map::new(),
        };
        Self {
            id: Uuid::new_v4().to_string(),
            title,
            color: "#70dec0".into(),
            updated,
            last_run_id: None,
            items: vec![root],
            links: vec![],
        }
    }

    pub fn root(&self) -> &Item {
        self.items
            .iter()
            .find(|i| i.kind == "Section" && i.parent_id.is_none())
            .expect("validated project root")
    }

    pub fn edit_question(&mut self, question: String) {
        self.updated = now();
        let item = self
            .items
            .iter_mut()
            .find(|i| i.kind == "Section" && i.parent_id.is_none())
            .unwrap();
        item.history.insert(
            0,
            Entry {
                id: Uuid::new_v4().to_string(),
                created: self.updated.clone(),
                body: format!("Previous objective — {}", item.objective),
                extra: Map::new(),
            },
        );
        item.objective = question;
        item.updated.clone_from(&self.updated);
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.id.trim().is_empty() || self.title.trim().is_empty() {
            return Err("The project needs an identifier and title.".into());
        }
        let mut items = HashMap::new();
        let mut tasks = HashSet::new();
        let mut comments = HashSet::new();
        let mut history = HashSet::new();
        let mut roots = 0;
        for item in &self.items {
            if item.id.trim().is_empty() || items.insert(&item.id, item).is_some() {
                return Err(format!("Duplicate or empty item identifier “{}”.", item.id));
            }
            if item.title.trim().is_empty()
                || !matches!(
                    item.status.as_str(),
                    "Open" | "In progress" | "In review" | "Complete"
                )
            {
                return Err(format!("Check the title and status on item “{}”.", item.id));
            }
            match item.kind.as_str() {
                "Section" => roots += usize::from(item.parent_id.is_none()),
                "Data" | "Code" | "Note" | "Reference" | "Result" | "Literature" | "Theory"
                    if item.parent_id.is_none() => {}
                _ => return Err(format!("Unsupported kind or parent on “{}”.", item.title)),
            }
            for name in ["year", "citation", "url", "motivation", "filePath"] {
                if item.extra.get(name).is_some_and(|field| !field.is_string()) {
                    return Err(format!("Invalid {name} on “{}”.", item.title));
                }
            }
            super::versions::validate(item)?;
            super::review::validate(item)?;
            super::conversation::validate_item(item)?;
            for task in &item.tasks {
                unique(&mut tasks, &task.id, "task")?;
                if !matches!(
                    task.depth.as_str(),
                    "Quick assessment"
                        | "Targeted investigation"
                        | "Detailed analysis"
                        | "Exploratory research"
                        | "Publication-ready"
                ) {
                    return Err(format!("Unsupported depth for task “{}”.", task.title));
                }
            }
            for note in &item.comments {
                unique(&mut comments, &note.entry.id, "comment")?;
                if let Some(source) = note.entry.extra.get("source") {
                    if source["itemId"].as_str() != Some(&item.id)
                        || !source["field"].is_string()
                        || !source["revision"].is_string()
                    {
                        return Err(format!("Invalid comment source on “{}”.", item.title));
                    }
                }
                if !matches!(note.kind.as_str(), "information" | "instruction") {
                    return Err(format!("Unsupported comment on “{}”.", item.title));
                }
            }
            for event in &item.history {
                unique(&mut history, &event.id, "history entry")?;
            }
        }
        if roots != 1 {
            return Err(format!(
                "Expected one root section. Found {roots}. Check for cycles or missing parents."
            ));
        }
        let mut checked = HashSet::new();
        for item in &self.items {
            let mut path = HashSet::new();
            let mut current = item;
            while let Some(parent) = &current.parent_id {
                if checked.contains(&current.id) {
                    break;
                }
                if !path.insert(&current.id) {
                    return Err(format!("Cycle in the section tree at “{}”.", current.title));
                }
                current = items
                    .get(parent)
                    .filter(|i| i.kind == "Section")
                    .ok_or_else(|| {
                        format!("Missing parent section “{parent}” for “{}”.", current.title)
                    })?;
            }
            checked.extend(path);
            for id in item.context_ids.iter().flatten() {
                if !items.contains_key(id) {
                    return Err(format!("Missing context item “{id}” for “{}”.", item.title));
                }
            }
        }
        let mut ids = HashSet::new();
        let mut edges = HashSet::new();
        for link in &self.links {
            unique(&mut ids, &link.id, "link")?;
            if !items.contains_key(&link.from)
                || !items.contains_key(&link.to)
                || link.from == link.to
            {
                return Err(format!(
                    "Broken link from “{}” to “{}”. Check both endpoints.",
                    link.from, link.to
                ));
            }
            if link.label.trim().is_empty()
                || !edges.insert((
                    &link.from,
                    &link.to,
                    link.label.trim(),
                    link.locator.as_deref().unwrap_or("").trim(),
                ))
            {
                return Err(format!(
                    "Duplicate or unnamed relationship from “{}” to “{}”.",
                    link.from, link.to
                ));
            }
        }
        Ok(())
    }
}

fn unique<'a>(ids: &mut HashSet<&'a str>, id: &'a str, kind: &str) -> Result<(), String> {
    if id.trim().is_empty() || !ids.insert(id) {
        return Err(format!("Duplicate or empty {kind} identifier “{id}”."));
    }
    Ok(())
}

fn version(db: &Connection) -> rusqlite::Result<i64> {
    db.query_row("PRAGMA user_version", [], |row| row.get(0))
}

fn rows<T: serde::de::DeserializeOwned>(db: &Connection, sql: &str) -> Result<Vec<T>, String> {
    let mut statement = db.prepare(sql).map_err(read_error)?;
    let records = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(read_error)?;
    records
        .map(|record| {
            serde_json::from_str(&record.map_err(read_error)?)
                .map_err(|error| format!("Invalid project record. {error}"))
        })
        .collect()
}

fn read_error(error: rusqlite::Error) -> String {
    format!("Cannot read this project. {error}")
}

pub(super) fn read_snapshot(db: &Connection) -> Result<(Document, i64), String> {
    match version(db).map_err(read_error)? {
        1 => {
            let (mut doc, revision) = db.query_row(
                "SELECT project.id, project.title, objective, revision FROM project CROSS JOIN sections WHERE parent_id IS NULL",
                [], |row| {
                    let mut doc = Document::new(row.get(1)?, row.get(2)?);
                    doc.id = row.get(0)?;
                    Ok((doc, row.get(3)?))
                }).map_err(read_error)?;
            // v1 did not store timestamps. Keep a stable revision until the first edit.
            doc.updated = format!("v1-{revision}");
            doc.items[0].updated.clone_from(&doc.updated);
            doc.validate()?;
            Ok((doc, revision))
        }
        2 => {
            let (mut doc, revision) = db.query_row(
                "SELECT id, title, color, updated, last_run_id, revision FROM project WHERE singleton=1",
                [], |row| Ok((Document { id: row.get(0)?, title: row.get(1)?, color: row.get(2)?,
                    updated: row.get(3)?, last_run_id: row.get(4)?, items: vec![], links: vec![] }, row.get(5)?))
            ).map_err(read_error)?;
            doc.items = rows(db, "SELECT record FROM items ORDER BY position")?;
            doc.links = rows(db, "SELECT record FROM links ORDER BY position")?;
            doc.validate()?;
            Ok((doc, revision))
        }
        _ => Err("This folder does not contain a supported project.".into()),
    }
}

pub(super) fn replace_records(
    db: &Connection,
    doc: &Document,
    revision: i64,
) -> rusqlite::Result<()> {
    if version(db)? == 1 {
        db.execute_batch(include_str!("../../migrations/002_records.sql"))?;
    }
    db.execute(
        "INSERT INTO project (singleton, id, title, revision, color, updated, last_run_id)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(singleton) DO UPDATE SET
         title=excluded.title, revision=excluded.revision, color=excluded.color,
         updated=excluded.updated, last_run_id=excluded.last_run_id",
        params![
            doc.id,
            doc.title,
            revision,
            doc.color,
            doc.updated,
            doc.last_run_id
        ],
    )?;
    db.execute_batch("DELETE FROM links; DELETE FROM items;")?;
    let mut items = db.prepare("INSERT INTO items (record) VALUES (?1)")?;
    for item in &doc.items {
        items.execute([json!(item)])?;
    }
    let mut links = db.prepare("INSERT INTO links (record) VALUES (?1)")?;
    for link in &doc.links {
        links.execute([json!(link)])?;
    }
    search::index(db, doc)
}

pub(super) fn write_snapshot(
    path: &Path,
    doc: &Document,
    revision: i64,
    history: Vec<super::Run>,
    journal: &super::Journal,
) -> Result<(), String> {
    doc.validate()?;
    let save_error = |error| format!("Cannot create the project database. {error}");
    let mut db =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(save_error)?;
    let tx = db.transaction().map_err(save_error)?;
    tx.execute_batch(include_str!("../../migrations/001_project.sql"))
        .map_err(save_error)?;
    replace_records(&tx, doc, revision).map_err(save_error)?;
    super::runs::write_history(&tx, &doc.id, history)?;
    journal.write(&tx)?;
    tx.commit().map_err(save_error)
}
