use super::{Document, Project, Storage};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};
use tempfile::NamedTempFile;

#[derive(Serialize)]
pub struct Preview {
    title: String,
    root: String,
    sections: usize,
    evidence: usize,
    tasks: usize,
    links: usize,
    digest: String,
}

fn load(source: &str) -> Result<Vec<Value>, String> {
    let path = Path::new(source);
    if !path.is_absolute()
        || !path.is_file()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("json"))
    {
        return Err("Choose an existing project or workspace JSON file.".into());
    }
    let bytes = fs::read(path).map_err(|error| format!("Cannot read this export. {error}"))?;
    let data: Value =
        serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&bytes))
            .map_err(|error| format!("Cannot read JSON. {error}"))?;
    match data {
        Value::Object(mut object) if object.contains_key("projects") => {
            match object.remove("projects") {
                Some(Value::Array(rows)) if !rows.is_empty() => Ok(rows),
                _ => Err("The workspace has no projects to import.".into()),
            }
        }
        _ => Ok(vec![data]),
    }
}

fn digest(data: &Value) -> String {
    super::backup::checksum(data.to_string().as_bytes())
}

impl Storage {
    pub fn preview(&self, source: String) -> Result<Vec<Preview>, String> {
        Ok(load(&source)?
            .into_iter()
            .map(|row| {
                let items = row["items"]
                    .as_array()
                    .map(Vec::as_slice)
                    .unwrap_or_default();
                let sections = items
                    .iter()
                    .filter(|item| item["kind"] == "Section")
                    .count();
                let root = items
                    .iter()
                    .find(|item| item["kind"] == "Section" && item["parentId"].is_null());
                Preview {
                    title: row["title"]
                        .as_str()
                        .unwrap_or("Untitled project")
                        .to_owned(),
                    root: root
                        .and_then(|i| i["objective"].as_str())
                        .unwrap_or("No root question")
                        .to_owned(),
                    sections,
                    evidence: items.len() - sections,
                    tasks: items
                        .iter()
                        .filter_map(|i| i["tasks"].as_array())
                        .map(Vec::len)
                        .sum(),
                    links: row["links"].as_array().map_or(0, Vec::len),
                    digest: digest(&row),
                }
            })
            .collect())
    }

    pub fn import(
        &self,
        source: String,
        selection: String,
        folder: String,
    ) -> Result<Project, String> {
        let row = load(&source)?
            .into_iter()
            .find(|row| digest(row) == selection)
            .ok_or("The selected project changed. Preview the export again.")?;
        let doc = serde_json::from_value::<Document>(row)
            .map_err(|error| format!("Unsupported project record. {error}"))?;
        doc.validate()?;
        if !Path::new(&folder).is_absolute()
            || fs::read_dir(&folder)
                .map_err(|e| format!("Choose an existing destination folder. {e}"))?
                .next()
                .is_some()
        {
            return Err("Choose an empty folder for the imported project.".into());
        }
        self.install(folder, doc)
    }

    pub fn export(&self, id: String, destination: String) -> Result<(), String> {
        let path = Path::new(&destination);
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("json"))
        {
            return Err("Choose a full path ending in .json.".into());
        }
        let project = self.open(id)?;
        let file = NamedTempFile::new_in(path.parent().ok_or("Choose a destination folder.")?)
            .map_err(|e| format!("Cannot write to the destination folder. {e}"))?;
        serde_json::to_writer_pretty(&file, &project.document)
            .map_err(|e| format!("Cannot export this project. {e}"))?;
        file.persist_noclobber(path)
            .map_err(|e| format!("Choose an unused file name for the export. {e}"))?;
        self.last_output.remember(
            &project.location.id,
            &destination,
            super::LocationKind::Export,
        );
        Ok(())
    }
}
