use super::records::now;
use super::*;
use rusqlite::OptionalExtension;
use serde::Deserialize;
use std::fs::File;
use std::process::{Command, Stdio};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

const MANAGED: &str = "managed";

// One recorded file version. The browser adds an `id` and keeps the list in Item.extra.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileVersion {
    path: String,
    sha256: String,
    size: u64,
    modified: String,
    recorded: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    revision: Option<String>,
}

pub(super) fn validate(item: &records::Item) -> Result<(), String> {
    let invalid = || format!("Invalid file version or input choice on “{}”.", item.title);
    for (name, key) in [("versions", "id"), ("inputVersions", "itemId")] {
        let Some(list) = item.extra.get(name) else {
            continue;
        };
        let mut ids = std::collections::HashSet::new();
        for value in list.as_array().ok_or_else(invalid)? {
            let id = value[key].as_str().ok_or_else(invalid)?;
            if id.trim().is_empty() || !ids.insert(id) {
                return Err(invalid());
            }
            if name == "versions" {
                let v = FileVersion::deserialize(value).map_err(|_| invalid())?;
                if !matches!(item.kind.as_str(), "Code" | "Data")
                    || v.path.trim().is_empty()
                    || v.path.contains(['\0', '\n', '\r'])
                    || v.recorded.is_empty()
                    || v.sha256.len() != 64
                    || !v.sha256.bytes().all(|b| b.is_ascii_hexdigit())
                    || v.revision.is_some_and(|r| {
                        !matches!(r.len(), 40 | 64) || !r.bytes().all(|b| b.is_ascii_hexdigit())
                    })
                {
                    return Err(invalid());
                }
            } else if item.kind != "Result"
                || ["versionId", "pinned"]
                    .iter()
                    .any(|key| value[key].as_str().is_none_or(|s| s.trim().is_empty()))
            {
                // A missing former input still has a useful history. Its status is unavailable.
                return Err(invalid());
            }
        }
    }
    Ok(())
}

// `present` carries the current digest; `missing` means unavailable; `unchecked`
// means the path was never chosen on this computer, so it was not opened.
#[derive(Debug, Serialize)]
pub struct FileState {
    path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    sha256: Option<String>,
    state: &'static str,
}

fn input_error(error: impl std::fmt::Display) -> String {
    format!("Cannot read this file. Check the path and permissions. {error}")
}

// Only `managed/…` without traversal, drive or separator tricks resolves inside the project.
fn managed(folder: &Path, path: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = path.split('/').collect();
    let safe = parts.len() > 1
        && parts[0] == MANAGED
        && parts
            .iter()
            .all(|p| !p.is_empty() && *p != "." && *p != ".." && !p.contains(['\\', ':']));
    safe.then(|| {
        parts
            .iter()
            .fold(folder.to_path_buf(), |dir, p| dir.join(p))
    })
}

// Match backup policy for managed paths. Check every component, including
// the managed directory itself, before opening anything from a saved record.
fn contained(folder: &Path, file: &Path) -> Option<PathBuf> {
    let mut parent = folder.to_owned();
    for component in file.parent()?.strip_prefix(folder).ok()?.components() {
        parent.push(component);
        backup::directory(&parent).ok()?;
    }
    Some(file.to_owned())
}

fn hash(path: &Path, managed: bool) -> Result<(String, fs::Metadata), String> {
    let mut file = if managed {
        backup::regular_file(path)?
    } else {
        File::open(path).map_err(input_error)?
    };
    let metadata = file.metadata().map_err(input_error)?;
    if !metadata.is_file() {
        return Err("Choose a regular file.".into());
    }
    let sha256 = backup::hash_stream(&mut file, None).map_err(input_error)?;
    let after = file.metadata().map_err(input_error)?;
    if metadata.len() != after.len() || metadata.modified().ok() != after.modified().ok() {
        return Err("The input changed while it was being read. Try again.".into());
    }
    Ok((sha256, metadata))
}

// Compare the recorded digest with the raw blob at one specific commit.
// Reading the working file a second time could identify a different version.
fn git_revision(file: &Path, sha256: &str) -> Option<String> {
    let dir = file.parent()?;
    let name = file.file_name()?.to_str()?;
    let git = || {
        let mut command = Command::new("git");
        command
            .arg("-C")
            .arg(dir)
            .args(["--no-replace-objects", "-c", "core.fsmonitor=false"])
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_ALLOW_PROTOCOL", "")
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
        command
    };
    let output = git()
        .args(["rev-parse", "--verify", "--quiet", "HEAD"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let head = String::from_utf8(output.stdout).ok()?.trim().to_owned();
    let mut blob = git()
        .args(["cat-file", "blob", &format!("{head}:./{name}")])
        .stdout(Stdio::piped())
        .spawn()
        .ok()?;
    let committed = backup::hash_stream(blob.stdout.take()?, None);
    let ok = blob.wait().ok()?.success();
    (ok && committed.ok()? == sha256).then_some(head)
}

fn ensure_attachments(db: &Connection, schema: &str) -> Result<(), String> {
    db.execute_batch(&format!(
        "CREATE TABLE IF NOT EXISTS {schema}.attached_inputs (
            project_id TEXT NOT NULL, item_id TEXT NOT NULL, alias TEXT NOT NULL, path TEXT NOT NULL,
            PRIMARY KEY (project_id, alias)
        ) STRICT;"
    ))
    .map_err(registry_error)
}

impl Storage {
    // A restore retains only the original checksum and opaque file alias.
    // Reconnecting must never change that baseline or grant another project access.
    pub fn set_attachment_check(
        &self,
        id: String,
        item_id: String,
        alias: String,
        path: Option<String>,
    ) -> Result<(), String> {
        self.transaction(id, |db, project| {
            if !alias.starts_with("attached/")
                || !project.document.items.iter().any(|i| {
                    i.id == item_id
                        && i.kind == "Data"
                        && i.extra.get("versions")
                            .and_then(|v| v.as_array())
                            .is_some_and(|versions| versions.iter().any(|v| v["path"] == alias))
                })
            {
                return Err("Open the saved Data item and choose its attachment again.".into());
            }
            ensure_attachments(db, "registry")?;
            db.execute(
                "DELETE FROM registry.attached_inputs WHERE project_id=?1 AND item_id=?2 AND alias=?3",
                params![project.document.id, item_id, alias],
            ).map_err(registry_error)?;
            if let Some(local) = path {
                let file = Path::new(&local);
                if !selections::regular(file)?.is_file() {
                    return Err("Choose a regular file.".into());
                }
                backup::regular_file(file)?;
                db.execute(
                    "INSERT INTO registry.attached_inputs(project_id,item_id,alias,path) VALUES (?1,?2,?3,?4)",
                    params![project.document.id, item_id, alias, local],
                ).map_err(registry_error)?;
            }
            Ok(((), false))
        }).map(|_| ())
    }

    // Retain a selected file only when the researcher opts in while keeping
    // the excerpt. Persist the grant in the same commit as the Data item.
    // The local path and picker token never enter the document or journal.
    pub(super) fn track_excerpt(
        &self,
        db: &Connection,
        project: &Project,
        doc: &mut Document,
        binding: &selections::Binding,
    ) -> Result<(), String> {
        let invalid = "Review the selected file and source before keeping it.";
        let item = doc
            .items
            .iter_mut()
            .find(|i| {
                i.kind == "Data"
                    && i.extra
                        .get("excerptOrigin")
                        .is_some_and(|o| o["excerptId"] == binding.id)
                    && !project.document.items.iter().any(|old| old.id == i.id)
            })
            .ok_or(invalid)?;
        let excerpt = project
            .journal
            .turns
            .iter()
            .find(|t| item.extra["excerptOrigin"]["turnId"] == t.id)
            .and_then(|t| t.excerpts.iter().find(|e| e.id == binding.id))
            .ok_or(invalid)?;
        if item.summary != excerpt.text
            || item.title != excerpt.title
            || item.extra.get("locator").and_then(|v| v.as_str()) != Some(excerpt.locator.as_str())
            || item.extra.contains_key("versions")
        {
            return Err(invalid.into());
        }
        self.check_selection(binding, excerpt)
            .map_err(|e| format!("{e} To keep just the snapshot, turn off file checks."))?;
        let file = self
            .selections
            .lock()
            .map_err(|_| invalid)?
            .get(&binding.token)
            .ok_or(invalid)?
            .path
            .clone();
        let meta = selections::regular(&file)?;
        let version = Uuid::new_v4().to_string();
        let alias = format!("attached/{version}/{}", excerpt.title);
        ensure_attachments(db, "registry")?;
        db.execute(
            "INSERT INTO registry.attached_inputs(project_id,item_id,alias,path) VALUES (?1,?2,?3,?4)",
            params![project.document.id, item.id, alias, file.to_str().ok_or(invalid)?],
        ).map_err(registry_error)?;
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| OffsetDateTime::from(t).format(&Rfc3339).ok())
            .unwrap_or_default();
        item.extra.insert(
            "versions".into(),
            serde_json::json!([{
                "id": version, "path": alias, "sha256": binding.digest,
                "size": meta.len(), "recorded": now(), "modified": modified
            }]),
        );
        Ok(())
    }

    // External paths are opened automatically only after the researcher chose them
    // here. The list stays on this computer and is never imported or exported.
    fn approvals(&self) -> Result<Connection, String> {
        let db = self.registry()?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS approved_inputs (
                project_id TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY (project_id, path)
            ) STRICT;",
        )
        .map_err(registry_error)?;
        Ok(db)
    }

    pub fn record_input(&self, id: String, path: String) -> Result<FileVersion, String> {
        let db = self.approvals()?;
        let folder = PathBuf::from(lookup(&db, &id)?.folder);
        let typed = path.trim().replace('\\', "/");
        let (stored, file) = if let Some(file) = managed(&folder, &typed) {
            let real = contained(&folder, &file)
                .ok_or("The managed file is missing or links outside the project.")?;
            (typed, real)
        } else if Path::new(path.trim()).is_absolute() {
            let file = PathBuf::from(path.trim());
            let root = backup::directory(&folder.join(MANAGED))
                .ok()
                .and_then(|_| fs::canonicalize(folder.join(MANAGED)).ok());
            let real = fs::canonicalize(&file).map_err(input_error)?;
            match root.and_then(|root| real.strip_prefix(&root).ok().map(Path::to_owned)) {
                // A file picked inside the project is stored as a portable managed path.
                Some(inside) => (
                    format!("{MANAGED}/{}", inside.to_string_lossy().replace('\\', "/")),
                    folder.join(MANAGED).join(inside),
                ),
                None => (path.trim().to_owned(), file),
            }
        } else {
            return Err("Choose a file using its full path or a managed/ path.".into());
        };
        let (sha256, metadata) = hash(&file, stored.starts_with("managed/"))?;
        let revision = git_revision(&file, &sha256);
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| OffsetDateTime::from(time).format(&Rfc3339).ok())
            .unwrap_or_default();
        if !stored.starts_with("managed/") {
            db.execute(
                "INSERT OR IGNORE INTO approved_inputs (project_id, path) VALUES (?1, ?2)",
                params![id, stored],
            )
            .map_err(registry_error)?;
        }
        Ok(FileVersion {
            path: stored,
            sha256,
            size: metadata.len(),
            modified,
            recorded: now(),
            revision,
        })
    }

    pub fn check_inputs(&self, id: String, paths: Vec<String>) -> Result<Vec<FileState>, String> {
        let db = self.approvals()?;
        let folder = PathBuf::from(lookup(&db, &id)?.folder);
        ensure_attachments(&db, "main")?;
        let mut attached = db
            .prepare("SELECT path FROM attached_inputs WHERE project_id=?1 AND alias=?2")
            .map_err(registry_error)?;
        let mut approved = db
            .prepare("SELECT 1 FROM approved_inputs WHERE project_id = ?1 AND path = ?2")
            .map_err(registry_error)?;
        let mut states = vec![];
        for path in paths {
            let file = match managed(&folder, &path) {
                Some(file) => contained(&folder, &file),
                None if path.starts_with("attached/") => {
                    let Some(local) = attached
                        .query_row(params![id, path], |r| r.get::<_, String>(0))
                        .optional()
                        .map_err(registry_error)?
                    else {
                        states.push(FileState {
                            path,
                            sha256: None,
                            state: "unchecked",
                        });
                        continue;
                    };
                    let local = PathBuf::from(local);
                    selections::regular(&local).ok().map(|_| local)
                }
                None if approved.exists(params![id, path]).map_err(registry_error)? => {
                    Some(PathBuf::from(&path))
                }
                None => {
                    states.push(FileState {
                        path,
                        sha256: None,
                        state: "unchecked",
                    });
                    continue;
                }
            };
            let sha256 = file
                .and_then(|file| {
                    hash(
                        &file,
                        path.starts_with("managed/") || path.starts_with("attached/"),
                    )
                    .ok()
                })
                .map(|(sha256, _)| sha256);
            let state = if sha256.is_some() {
                "present"
            } else {
                "missing"
            };
            states.push(FileState {
                path,
                sha256,
                state,
            });
        }
        Ok(states)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    fn state(storage: &Storage, id: &str, path: &str) -> (&'static str, Option<String>) {
        let mut states = storage.check_inputs(id.into(), vec![path.into()]).unwrap();
        let s = states.pop().unwrap();
        (s.state, s.sha256)
    }

    #[test]
    fn records_managed_and_external_files_and_detects_edits_without_probing_imports() {
        let tmp = tempdir().unwrap();
        let storage = Storage::new(tmp.path().join("registry"));
        let folder = tmp.path().join("project");
        fs::create_dir_all(folder.join("managed/data")).unwrap();
        let project = storage
            .create(
                folder.to_str().unwrap().into(),
                "Study".into(),
                "Why?".into(),
            )
            .unwrap();
        let id = project.location.id.clone();
        let table = folder.join("managed/data/table.csv");
        fs::write(&table, "L,Q\n10,1.1\n").unwrap();
        let code = tmp.path().join("delta.py");
        fs::write(&code, "raise SystemExit('never run')\n").unwrap();

        let managed = storage
            .record_input(id.clone(), "managed\\data\\table.csv".into())
            .unwrap();
        assert_eq!(managed.path, "managed/data/table.csv");
        assert_eq!(managed.size, 11);
        // Picking the same file by its full path still stores a portable path.
        let picked = storage
            .record_input(id.clone(), table.to_str().unwrap().into())
            .unwrap();
        assert_eq!(
            (picked.path.as_str(), &picked.sha256),
            ("managed/data/table.csv", &managed.sha256)
        );
        let external = storage
            .record_input(id.clone(), code.to_str().unwrap().into())
            .unwrap();
        assert!(!external.recorded.is_empty() && !external.modified.is_empty());

        let code_path = code.to_str().unwrap();
        assert_eq!(
            state(&storage, &id, &managed.path).1,
            Some(managed.sha256.clone())
        );
        assert_eq!(
            state(&storage, &id, code_path).1,
            Some(external.sha256.clone())
        );
        fs::write(&table, "L,Q\n10,1.2\n").unwrap();
        fs::remove_file(&code).unwrap();
        let (edited, digest) = state(&storage, &id, &managed.path);
        assert_eq!(edited, "present");
        assert_ne!(digest, Some(managed.sha256.clone()));
        assert_eq!(state(&storage, &id, code_path), ("missing", None));
        fs::write(&table, "L,Q\n10,1.1\n").unwrap();
        fs::write(&code, "raise SystemExit('never run')\n").unwrap();

        // A restart keeps approvals; other projects and unchosen paths stay unopened.
        let storage = Storage::new(tmp.path().join("registry"));
        assert_eq!(state(&storage, &id, code_path).1, Some(external.sha256));
        assert_eq!(state(&storage, &id, &managed.path).1, Some(managed.sha256));
        let other = tmp.path().join("other");
        fs::create_dir(&other).unwrap();
        let other = storage
            .create(
                other.to_str().unwrap().into(),
                "Other".into(),
                "Why?".into(),
            )
            .unwrap();
        assert_eq!(
            state(&storage, &other.location.id, code_path),
            ("unchecked", None)
        );
        for path in [
            "managed/../../delta.py",
            "managed/./data/table.csv",
            "managed/C:/x",
            "../delta.py",
        ] {
            assert_eq!(state(&storage, &id, path), ("unchecked", None), "{path}");
        }
        assert!(storage.record_input(id.clone(), "delta.py".into()).is_err());
        assert!(storage
            .record_input(id, folder.to_str().unwrap().into())
            .is_err());
    }

    #[test]
    fn git_revision_requires_identical_committed_content() {
        let tmp = tempdir().unwrap();
        let git = |args: &[&str]| {
            Command::new("git")
                .arg("-C")
                .arg(tmp.path())
                .args([
                    "-c",
                    "user.name=Test",
                    "-c",
                    "user.email=test@example.invalid",
                ])
                .args(["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"])
                .args(args)
                .output()
                .is_ok_and(|o| o.status.success())
        };
        if !git(&["init", "-q"]) {
            eprintln!("git unavailable; skipped");
            return;
        }
        let file = tmp.path().join("calc.py");
        fs::write(&file, "print(1)\n").unwrap();
        assert!(git(&["add", "calc.py"]) && git(&["commit", "-qm", "calc"]));
        let first = hash(&file, false).unwrap().0;
        let head = git_revision(&file, &first).expect("committed revision");
        assert!(matches!(head.len(), 40 | 64));
        fs::write(&file, "print(2)\n").unwrap();
        assert_eq!(git_revision(&file, &hash(&file, false).unwrap().0), None);
        assert_eq!(git_revision(&file, &first), Some(head));
        fs::write(tmp.path().join("untracked.py"), "").unwrap();
        assert_eq!(git_revision(&tmp.path().join("untracked.py"), &first), None);
    }

    #[test]
    fn rejects_malformed_or_ambiguous_version_records() {
        let mut item = Document::new("Study".into(), "Why?".into()).items.remove(0);
        item.kind = "Data".into();
        let mut version = json!({ "id":"v", "path":"managed/a.csv", "modified":"", "recorded":now(),
            "size":4, "sha256":"a".repeat(64) });
        item.extra.insert("versions".into(), json!([version]));
        assert!(validate(&item).is_ok());
        item.extra
            .insert("versions".into(), json!([version, version]));
        assert!(validate(&item).is_err());
        version["sha256"] = json!("ab");
        item.extra.insert("versions".into(), json!([version]));
        assert!(validate(&item).is_err());
        item.kind = "Result".into();
        item.extra.clear();
        let pin = json!({ "itemId":"gone", "versionId":"v", "pinned":now() });
        item.extra.insert("inputVersions".into(), json!([pin]));
        assert!(validate(&item).is_ok());
        item.extra.insert("inputVersions".into(), json!([pin, pin]));
        assert!(validate(&item).is_err());
    }
}
