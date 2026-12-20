use super::{lookup, open_database, read_project, Connection, Document, OpenFlags, Storage};
use rusqlite::{params, TransactionBehavior};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct Hit {
    id: String,
    title: String,
    kind: String,
    excerpt: String,
}

pub(super) fn index(db: &Connection, doc: &Document) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE VIRTUAL TABLE IF NOT EXISTS item_search USING fts5(
            id UNINDEXED, kind UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2'
         );
         DELETE FROM item_search;",
    )?;
    // A locator belongs to the item making the citation. Opening it lets the
    // reader see the claim and follow its outgoing evidence.
    let mut locators: HashMap<&str, Vec<&str>> = HashMap::new();
    for link in &doc.links {
        if let Some(text) = &link.locator {
            locators.entry(&link.from).or_default().push(text);
        }
    }
    let mut add = db.prepare("INSERT INTO item_search(id,kind,title,body) VALUES (?1,?2,?3,?4)")?;
    for item in &doc.items {
        let mut fields = vec![item.objective.as_str(), &item.summary, &item.guidance];
        for field in ["motivation", "citation", "year", "url"] {
            if let Some(value) = item.extra.get(field).and_then(|v| v.as_str()) {
                fields.push(value);
            }
        }
        if let Some(a) = item.extra.get("assessment") {
            for name in ["claim", "assumptions", "limits"] {
                fields.extend(a[name].as_str());
            }
        }
        if let Some(log) = item.extra.get("reviewLog").and_then(|v| v.as_array()) {
            for r in log {
                for name in ["reason", "correction"] {
                    fields.extend(r[name].as_str());
                }
                if r["action"] == "Objection" {
                    fields.extend(r["evidence"].as_str());
                }
            }
        }
        for task in &item.tasks {
            fields.extend([task.title.as_str(), task.details.as_str()]);
            if let Some(result) = &task.result {
                fields.push(result);
            }
        }
        fields.extend(locators.remove(item.id.as_str()).unwrap_or_default());
        fields.retain(|field| !field.is_empty());
        add.execute(params![item.id, item.kind, item.title, fields.join("\n")])?;
    }
    Ok(())
}

fn query(db: &Connection, input: &str) -> rusqlite::Result<Vec<Hit>> {
    // The FTS tokenizer drops punctuation. A literal leading '>' must stay
    // significant when a researcher switches from Actions back to Project.
    if input.starts_with('>') {
        let mut statement = db.prepare(
            "SELECT id, title, kind, substr(body, max(1, instr(lower(body),lower(?1))-50), 160)
             FROM item_search WHERE instr(lower(title),lower(?1)) OR instr(lower(body),lower(?1))
             ORDER BY title,id LIMIT 100",
        )?;
        let rows = statement.query_map([input], |row| {
            Ok(Hit {
                id: row.get(0)?,
                title: row.get(1)?,
                kind: row.get(2)?,
                excerpt: row.get(3)?,
            })
        })?;
        return rows.collect();
    }
    if !input.chars().any(char::is_alphanumeric) {
        return Ok(vec![]);
    }
    // Treat input as one literal phrase with a partial final word. Never
    // interpret punctuation, quotes, NEAR or column names as FTS operators.
    let phrase = format!("\"{}\"*", input.trim().replace('"', "\"\""));
    let mut statement = db.prepare(
        "SELECT id, title, kind, snippet(item_search, 3, '', '', '…', 24)
         FROM item_search WHERE item_search MATCH ?1
         ORDER BY bm25(item_search, 0, 0, 5, 1), title, id LIMIT 100",
    )?;
    let rows = statement.query_map([phrase], |row| {
        Ok(Hit {
            id: row.get(0)?,
            title: row.get(1)?,
            kind: row.get(2)?,
            excerpt: row.get(3)?,
        })
    })?;
    rows.collect()
}

fn search_error(error: rusqlite::Error) -> String {
    format!("Could not search this project. Try rebuilding the index. {error}")
}

impl Storage {
    pub fn search(&self, id: String, text: String) -> Result<Vec<Hit>, String> {
        let location = lookup(&self.registry()?, &id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let tx = db.transaction().map_err(search_error)?;
        let saved: String = tx
            .query_row("SELECT id FROM project", [], |row| row.get(0))
            .map_err(search_error)?;
        if saved != id {
            return Err("The project has moved. Locate it again.".into());
        }
        let version: i64 = tx
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(search_error)?;
        if version == 1 {
            // Opening an old, possibly read-only project must not migrate it.
            let memory = Connection::open_in_memory().map_err(search_error)?;
            index(&memory, &read_project(&tx, location)?.document).map_err(search_error)?;
            return query(&memory, &text).map_err(search_error);
        }
        query(&tx, &text).map_err(search_error)
    }

    pub fn rebuild_index(&self, id: String) -> Result<(), String> {
        let location = lookup(&self.registry()?, &id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(search_error)?;
        let project = read_project(&tx, location)?;
        tx.execute_batch("DROP TABLE IF EXISTS item_search")
            .map_err(search_error)?;
        index(&tx, &project.document).map_err(search_error)?;
        tx.commit().map_err(search_error)
    }
}
