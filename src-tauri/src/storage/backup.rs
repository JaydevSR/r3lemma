use super::*;
use rusqlite::config::DbConfig;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs::File;
use std::io::{self, Read, Write};
use tempfile::{TempDir, TempPath};

const MANAGED: &str = "managed";
const MANIFEST: &str = "manifest.json";
const CHECKSUM: &str = "manifest.sha256";

#[derive(Debug, Serialize)]
pub struct BackupReport {
    pub files: usize,
    pub external: Vec<String>,
    pub missing: Vec<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema_version: i64,
    project_id: String,
    revision: i64,
    database: String,
    files: Vec<ManagedFile>,
    external: Vec<String>,
    missing: Vec<String>,
}

#[derive(Serialize, Deserialize, Eq, PartialEq, Ord, PartialOrd)]
#[serde(deny_unknown_fields)]
struct ManagedFile {
    path: String,
    sha256: String,
}

fn file_error(error: io::Error) -> String {
    format!("Cannot access the backup or project files. {error}")
}

pub(super) fn linked(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Includes directory junctions and other reparse points.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    metadata.is_symlink()
}

pub(super) fn directory(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(file_error)?;
    if linked(&metadata) || !metadata.is_dir() {
        return Err(format!(
            "Choose a real folder without links. Check {}.",
            path.display()
        ));
    }
    Ok(())
}

fn stage(source: &Path, target: &Path) -> Result<TempDir, String> {
    for path in [source, target] {
        if !path.is_absolute() {
            return Err("Choose existing folders using their full paths.".into());
        }
        for parent in path.ancestors() {
            directory(parent)?;
        }
    }
    let resolved_source = fs::canonicalize(source).map_err(file_error)?;
    let resolved_target = fs::canonicalize(target).map_err(file_error)?;
    if resolved_target.starts_with(&resolved_source)
        || resolved_source.starts_with(&resolved_target)
        || fs::read_dir(target).map_err(file_error)?.next().is_some()
    {
        return Err("Choose a separate, empty destination folder outside the source.".into());
    }
    TempDir::new_in(target).map_err(file_error)
}

pub(super) fn regular_file(path: &Path) -> Result<File, String> {
    let metadata = fs::symlink_metadata(path).map_err(file_error)?;
    if linked(&metadata) || !metadata.is_file() {
        return Err(format!(
            "Expected a regular file at {}. Links are unsupported.",
            path.display()
        ));
    }
    let file = File::open(path).map_err(file_error)?;
    #[cfg(windows)]
    let links = winapi_util::file::information(&file)
        .map_err(file_error)?
        .number_of_links();
    #[cfg(unix)]
    let links = std::os::unix::fs::MetadataExt::nlink(&file.metadata().map_err(file_error)?);
    if links != 1 {
        return Err(format!(
            "Remove the hard link at {} and retry.",
            path.display()
        ));
    }
    Ok(file)
}

fn digest_hex(hash: Sha256) -> String {
    use std::fmt::Write;
    let mut hex = String::with_capacity(64);
    for byte in hash.finalize() {
        write!(&mut hex, "{byte:02x}").unwrap();
    }
    hex
}

pub(super) fn checksum(bytes: &[u8]) -> String {
    digest_hex(Sha256::new().chain_update(bytes))
}

// Hash exactly the bytes being copied. Large datasets need only a fixed-size buffer.
fn digest(source: &Path, target: Option<&Path>) -> Result<String, String> {
    let input = regular_file(source)?;
    let output = target
        .map(File::create_new)
        .transpose()
        .map_err(file_error)?;
    hash_stream(input, output).map_err(file_error)
}

pub(super) fn hash_stream(mut input: impl Read, mut output: Option<File>) -> io::Result<String> {
    let mut buffer = vec![0; 64 * 1024];
    let mut hash = Sha256::new();
    loop {
        let n = input.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
        if let Some(file) = &mut output {
            file.write_all(&buffer[..n])?;
        }
    }
    if let Some(file) = output {
        file.sync_all()?;
    }
    Ok(digest_hex(hash))
}

// Walk the real tree, never paths supplied by the manifest or document.
fn managed_files(source: &Path, target: Option<&Path>) -> Result<Vec<ManagedFile>, String> {
    let mut files = vec![];
    let mut pending = vec![PathBuf::from(MANAGED)];
    while let Some(dir) = pending.pop() {
        if let Some(target) = target {
            fs::create_dir(target.join(&dir)).map_err(file_error)?;
        }
        let folder = source.join(&dir);
        if dir == Path::new(MANAGED)
            && fs::symlink_metadata(&folder).is_err_and(|e| e.kind() == io::ErrorKind::NotFound)
        {
            continue;
        }
        directory(&folder)?;
        let mut names = BTreeSet::new();
        for entry in fs::read_dir(&folder).map_err(file_error)? {
            let entry = entry.map_err(file_error)?;
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| "Managed files need valid Unicode names.")?;
            if name.contains(['\\', '/', ':'])
                || name.ends_with(['.', ' '])
                || !names.insert(name.to_lowercase())
            {
                return Err(format!(
                    "Ambiguous managed file name “{name}”. Rename it and retry."
                ));
            }
            let path = dir.join(name);
            if entry.file_type().map_err(file_error)?.is_dir() {
                pending.push(path);
            } else {
                let sha256 = digest(&entry.path(), target.map(|p| p.join(&path)).as_deref())?;
                files.push(ManagedFile {
                    path: path.to_string_lossy().replace('\\', "/"),
                    sha256,
                });
            }
        }
    }
    files.sort();
    Ok(files)
}

fn summary_path(line: &str) -> Option<&str> {
    let line = line.trim();
    // The pilot notes use “Source: path, function …” and “Source: path and …”.
    let path = line.strip_prefix("Source:").map_or(line, |source| {
        source.trim().split([',', ' ']).next().unwrap_or_default()
    });
    if path.contains("://") || path.is_empty() {
        return None;
    }
    let name = path.rsplit(['/', '\\']).next()?;
    let (stem, extension) = name.rsplit_once('.')?;
    let rooted = path.starts_with(['/', '\\'])
        || path.starts_with("managed/")
        || path.starts_with("managed\\")
        || path.as_bytes().get(1) == Some(&b':');
    (!stem.is_empty()
        && extension.starts_with(char::is_alphabetic)
        && extension.chars().all(char::is_alphanumeric)
        && (rooted || !path.contains(char::is_whitespace)))
    .then_some(path)
}

fn dependencies(doc: &Document, files: &[ManagedFile]) -> BackupReport {
    let mut external = BTreeSet::new();
    let mut missing = BTreeSet::new();
    for item in &doc.items {
        if !matches!(item.kind.as_str(), "Data" | "Code") {
            continue;
        }
        let field = item.extra.get("filePath").and_then(|v| v.as_str());
        // A finding can still use an older version after another file is recorded.
        // Report dependencies from every retained version without opening them.
        let recorded = item
            .extra
            .get("versions")
            .and_then(|list| list.as_array())
            .into_iter()
            .flatten()
            .filter_map(|version| version["path"].as_str());
        for path in field
            .into_iter()
            .chain(recorded)
            .chain(item.summary.lines().filter_map(summary_path))
        {
            let path = path.trim();
            let normalized = path.replace('\\', "/");
            let relative = normalized.strip_prefix("./").unwrap_or(&normalized);
            if relative.starts_with("managed/") && !relative.split('/').any(|p| p == "..") {
                if files
                    .binary_search_by(|file| file.path.as_str().cmp(relative))
                    .is_err()
                {
                    missing.insert(path.to_owned());
                }
            } else if !path.is_empty() {
                // External references are advisory. Never probe arbitrary paths in an import.
                external.insert(path.to_owned());
            }
        }
    }
    BackupReport {
        files: files.len(),
        external: external.into_iter().collect(),
        missing: missing.into_iter().collect(),
    }
}

fn read_manifest(source: &Path) -> Result<Manifest, String> {
    let mut bytes = vec![];
    regular_file(&source.join(MANIFEST))?
        .read_to_end(&mut bytes)
        .map_err(file_error)?;
    let mut expected = String::new();
    regular_file(&source.join(CHECKSUM))?
        .take(65)
        .read_to_string(&mut expected)
        .map_err(file_error)?;
    if checksum(&bytes) != expected {
        return Err("Damaged backup. The manifest checksum does not match.".into());
    }
    let manifest: Manifest =
        serde_json::from_slice(&bytes).map_err(|e| format!("Invalid backup manifest. {e}"))?;
    if manifest.schema_version != 2 || manifest.revision < 1 {
        return Err("Unsupported project schema or revision in this backup.".into());
    }
    Ok(manifest)
}

fn read_document(
    path: &Path,
    manifest: &Manifest,
) -> Result<(Document, Vec<Run>, Journal), String> {
    // Read a verified private copy, isolated from any journal files in the backup.
    let invalid = |e| format!("Invalid backup database. {e}");
    let db =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(invalid)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)
        .map_err(invalid)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_VIEW, false)
        .map_err(invalid)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)
        .map_err(invalid)?;
    let version: i64 = db
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(invalid)?;
    let integrity: String = db
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(invalid)?;
    if version != manifest.schema_version || integrity != "ok" {
        return Err("The backup database failed its integrity or schema check.".into());
    }
    let (document, revision) = read_snapshot(&db)?;
    if document.id != manifest.project_id || revision != manifest.revision {
        return Err(
            "The backup database and manifest describe different projects or revisions.".into(),
        );
    }
    let history = runs::read_history(&db, &document.id, None)?;
    let journal = Journal::read(&db)?;
    runs::validate_origins(&journal, &history)?;
    Ok((document, history, journal))
}

// The destination stays unregistered until the database and all managed files are ready.
fn publish<T>(
    stage: &Path,
    target: &Path,
    finish: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let staged = stage.join(MANAGED);
    let installed = target.join(MANAGED);
    fs::rename(&staged, &installed).map_err(file_error)?;
    let result = finish();
    if result.is_err() {
        fs::rename(&installed, &staged).map_err(file_error)?;
    }
    result
}

impl Storage {
    pub fn backup(&self, id: String, folder: String) -> Result<BackupReport, String> {
        let location = lookup(&self.registry()?, &id)?;
        let source = Path::new(&location.folder);
        let target = Path::new(&folder);
        let staging = stage(source, target)?;
        let staged = staging.path();
        regular_file(&source.join(PROJECT_DB))?;
        // The run log can advance without an item edit. Read both in one snapshot.
        let (project, history) = {
            let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            let tx = db.transaction().map_err(|e| e.to_string())?;
            let project = read_project(&tx, location.clone())?;
            let history = runs::read_history(&tx, &id, None)?;
            runs::validate_origins(&project.journal, &history)?;
            (project, history)
        };
        let database_path = staged.join(PROJECT_DB);
        File::create_new(&database_path).map_err(file_error)?;
        write_snapshot(
            &database_path,
            &project.document,
            project.revision,
            history,
            &project.journal,
        )?;
        let files = managed_files(source, Some(staged))?;
        let current = self.open(id.clone())?;
        if current.revision != project.revision
            || current.journal.revision != project.journal.revision
            || current.location.folder != location.folder
            || project.location.folder != location.folder
            || managed_files(source, None)? != files
        {
            return Err(
                "The project changed during backup. Retry after finishing your edits.".into(),
            );
        }
        let report = dependencies(&project.document, &files);
        let manifest = Manifest {
            schema_version: 2,
            project_id: id,
            revision: project.revision,
            database: digest(&database_path, None)?,
            files,
            external: report.external.clone(),
            missing: report.missing.clone(),
        };
        let bytes = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        fs::write(staged.join(CHECKSUM), checksum(&bytes)).map_err(file_error)?;
        fs::write(staged.join(MANIFEST), bytes).map_err(file_error)?;
        publish(staged, target, || {
            let mut guards = Vec::new();
            for name in [PROJECT_DB, CHECKSUM, MANIFEST] {
                let output = target.join(name);
                TempPath::try_from_path(staged.join(name))
                    .map_err(file_error)?
                    .persist_noclobber(&output)
                    .map_err(|e| file_error(e.error))?;
                guards.push(TempPath::try_from_path(output).map_err(file_error)?);
            }
            for mut guard in guards {
                guard.disable_cleanup(true);
            }
            Ok(report)
        })
        .inspect(|_| {
            self.last_output
                .remember(&manifest.project_id, &folder, LocationKind::Backup)
        })
    }

    pub fn restore(&self, source: String, folder: String) -> Result<Project, String> {
        let source = Path::new(&source);
        let target = Path::new(&folder);
        let staging = stage(source, target)?;
        let staged = staging.path();
        let manifest = read_manifest(source)?;
        let database_path = staged.join(PROJECT_DB);
        if digest(&source.join(PROJECT_DB), Some(&database_path))? != manifest.database {
            return Err("Damaged backup. The database checksum does not match.".into());
        }
        let (document, history, journal) = read_document(&database_path, &manifest)?;
        if managed_files(source, Some(staged))? != manifest.files {
            return Err(
                "Damaged backup. Check for missing, added or changed managed files.".into(),
            );
        }
        // Recreate from validated records. Never install SQL from the backup.
        publish(staged, target, || {
            self.install_with_history(folder.clone(), document, history, journal, false)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn folder(parent: &Path, name: &str) -> String {
        let path = parent.join(name);
        fs::create_dir(&path).unwrap();
        path.to_str().unwrap().to_owned()
    }

    fn fixture(tmp: &Path) -> (Storage, Project, String) {
        let storage = Storage::new(tmp.join("registry"));
        let source = folder(tmp, "source");
        let backup = folder(tmp, "backup");
        let mut document = Document::new("Study".into(), "Question?".into());
        let mut data = Document::new("Source data".into(), String::new())
            .items
            .remove(0);
        data.kind = "Data".into();
        data.id = "data".into();
        data.extra
            .insert("filePath".into(), "managed/data/table.csv".into());
        data.summary = "Q = 1.2\nmanaged/missing.py\nSource: experiments/brief.md and the pilot records.\n../external.csv".into();
        document.items.push(data);
        let project = storage.install(source.clone(), document).unwrap();
        let managed = Path::new(&source).join("managed/data");
        fs::create_dir_all(&managed).unwrap();
        fs::write(managed.join("table.csv"), b"Q\n1.2\n").unwrap();
        fs::write(tmp.join("external.csv"), b"private").unwrap();
        (storage, project, backup)
    }

    #[test]
    fn backup_lists_version_paths_and_restores_their_records() {
        let tmp = tempdir().unwrap();
        let (storage, project, backup) = fixture(tmp.path());
        let mut document = project.document;
        let versions = serde_json::json!([
            { "id":"a", "path":"managed/previous.csv", "sha256":"a".repeat(64), "size":1, "recorded":"2026-01-02T03:04:05Z", "modified":"2026-01-02T03:04:05Z" },
            { "id":"b", "path":tmp.path().join("external.csv"), "sha256":"b".repeat(64), "size":7, "recorded":"2026-01-02T03:04:05Z", "modified":"2026-01-02T03:04:05Z" }
        ]);
        document.items[1]
            .extra
            .insert("versions".into(), versions.clone());
        let id = project.location.id;
        storage
            .save_document(id.clone(), project.revision, document)
            .unwrap();
        let report = storage.backup(id, backup.clone()).unwrap();
        assert!(report
            .missing
            .iter()
            .any(|name| name == "managed/previous.csv"));
        assert!(report
            .external
            .iter()
            .any(|name| Path::new(name) == tmp.path().join("external.csv")));
        let restored = storage
            .restore(backup, folder(tmp.path(), "restore"))
            .unwrap();
        assert_eq!(restored.document.items[1].extra["versions"], versions);
    }

    #[test]
    fn backup_and_restore_keep_files_and_records_independent() {
        let tmp = tempdir().unwrap();
        let (storage, project, backup) = fixture(tmp.path());
        let target = folder(tmp.path(), "restore");
        let id = project.location.id;
        let source_db = Path::new(&project.location.folder).join(PROJECT_DB);
        let before = fs::read(&source_db).unwrap();
        let saved = storage.backup(id.clone(), backup.clone()).unwrap();
        assert_eq!(saved.files, 1);
        assert_eq!(saved.external, ["../external.csv", "experiments/brief.md"]);
        assert_eq!(saved.missing, ["managed/missing.py"]);
        assert!(!Path::new(&backup).join("external.csv").exists());
        let restored = storage.restore(backup, target.clone()).unwrap();
        assert_ne!(restored.location.id, id);
        assert_eq!(restored.document.items[1].id, "data");
        let copy = Path::new(&target).join("managed/data/table.csv");
        assert_eq!(fs::read(&copy).unwrap(), b"Q\n1.2\n");
        fs::write(copy, b"edited").unwrap();
        let new_id = restored.location.id;
        storage
            .save(new_id.clone(), restored.revision, "Revised?".into())
            .unwrap();
        assert_eq!(storage.open(new_id).unwrap().question, "Revised?");
        assert_eq!(storage.open(id).unwrap().question, "Question?");
        assert_eq!(fs::read(&source_db).unwrap(), before);
        assert_eq!(
            fs::read(Path::new(&project.location.folder).join("managed/data/table.csv")).unwrap(),
            b"Q\n1.2\n"
        );
    }

    fn seal(backup: &Path, manifest: &Manifest) {
        let bytes = serde_json::to_vec_pretty(manifest).unwrap();
        fs::write(backup.join(CHECKSUM), checksum(&bytes)).unwrap();
        fs::write(backup.join(MANIFEST), bytes).unwrap();
    }

    #[test]
    fn damage_and_resealed_path_traversal_leave_no_partial_project() {
        let tmp = tempdir().unwrap();
        let (storage, project, backup) = fixture(tmp.path());
        storage.backup(project.location.id, backup.clone()).unwrap();
        let target = folder(tmp.path(), "restore");
        let reject = || {
            assert!(storage.restore(backup.clone(), target.clone()).is_err());
            assert_eq!(fs::read_dir(&target).unwrap().count(), 0);
            assert_eq!(storage.list().unwrap().len(), 1);
        };
        let path = Path::new(&backup);
        let mut manifest = read_manifest(path).unwrap();
        for file in [MANIFEST, PROJECT_DB, "managed/data/table.csv"] {
            let file = path.join(file);
            let before = fs::read(&file).unwrap();
            fs::write(&file, b"damage").unwrap();
            reject();
            fs::write(&file, before).unwrap();
        }
        manifest.files[0].path = "managed/../../external.csv".into();
        seal(path, &manifest);
        reject();
        assert_eq!(
            fs::read(tmp.path().join("external.csv")).unwrap(),
            b"private"
        );
    }

    #[test]
    fn links_nested_destinations_and_registration_failure_do_not_leave_files() {
        let tmp = tempdir().unwrap();
        let (storage, project, backup) = fixture(tmp.path());
        let nested = folder(Path::new(&project.location.folder), "nested");
        let id = project.location.id;
        assert!(storage.backup(id.clone(), nested).is_err());
        let link = Path::new(&project.location.folder).join("managed/alias");
        fs::hard_link(tmp.path().join("external.csv"), &link).unwrap();
        assert!(storage.backup(id.clone(), backup.clone()).is_err());
        assert_eq!(fs::read_dir(&backup).unwrap().count(), 0);
        fs::remove_file(link).unwrap();
        storage.backup(id, backup.clone()).unwrap();
        let target = folder(tmp.path(), "restore");
        let occupied = Path::new(&target).join("keep");
        fs::write(&occupied, b"existing").unwrap();
        assert!(storage.restore(backup.clone(), target.clone()).is_err());
        assert_eq!(fs::read(&occupied).unwrap(), b"existing");
        fs::remove_file(occupied).unwrap();
        let blocked = Storage::new(tmp.path().join("external.csv"));
        assert!(blocked.restore(backup.clone(), target.clone()).is_err());
        assert_eq!(fs::read_dir(&target).unwrap().count(), 0);
        storage.restore(backup, target).unwrap();
    }

    #[test]
    fn restored_database_uses_application_schema_and_discards_foreign_triggers() {
        let tmp = tempdir().unwrap();
        let (storage, project, backup) = fixture(tmp.path());
        storage.backup(project.location.id, backup.clone()).unwrap();
        let path = Path::new(&backup);
        let mut manifest = read_manifest(path).unwrap();
        let database = path.join(PROJECT_DB);
        Connection::open(&database)
            .unwrap()
            .execute_batch(
                "CREATE TRIGGER block_edits BEFORE UPDATE ON project
             BEGIN SELECT RAISE(ABORT, 'unexpected trigger'); END;",
            )
            .unwrap();
        manifest.database = digest(&database, None).unwrap();
        seal(path, &manifest);
        let restored = storage
            .restore(backup, folder(tmp.path(), "restored"))
            .unwrap();
        storage
            .save(restored.location.id, restored.revision, "Revised?".into())
            .unwrap();
    }
}
