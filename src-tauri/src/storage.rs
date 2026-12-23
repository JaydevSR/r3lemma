mod backup;
mod catalog;
pub use catalog::ProviderEdit;
mod records;
pub use backup::BackupReport;
mod context;
mod conversation;
mod deletion;
pub use deletion::Deletion;
mod parked;
mod recovery;
pub use recovery::Unsent;
mod pdf;
mod selections;
pub use parked::{DeviceDraft, DraftIndex};
pub(crate) mod preset;
pub use conversation::Excerpt as ConversationExcerpt;
pub use conversation::{ConversationEdit, Journal, Submission};
pub use pdf::SelectedPdf;
pub use pdf::{Attachment as PdfAttachment, Page as PdfPage, PassageBinding, PassageReview};
pub use selections::{Candidate, ProjectSource, SelectedText};
mod drafts;
mod outline;
pub use drafts::{Brief, DraftFailure, DraftPreview};
pub use outline::Outline;
mod exchange;
mod handoff;
#[cfg(test)]
#[path = "storage/tests.rs"]
mod record_tests;
pub use handoff::Handoff;
mod reveal;
mod review;
pub use reveal::LocationKind;
mod rework;
mod roles;
pub use roles::Defaults;
mod runs;
mod search;
pub use context::{Settings, WorkPreview, WorkScope};
pub use exchange::Preview;
pub use records::Document;
use records::{read_snapshot, replace_records, write_snapshot};
pub use runs::{ChatPreview, ChatRequest, ComparisonPreview, EvidenceReview, Progress, Run};
pub use search::Hit;
mod versions;
pub use versions::{FileState, FileVersion};

use rusqlite::{params, Connection, OpenFlags, Row, TransactionBehavior};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;
use uuid::Uuid;

const PROJECT_DB: &str = "project.sqlite3";

#[derive(Clone, Debug, Serialize)]
pub struct Location {
    id: String,
    title: String,
    folder: String,
}

#[derive(Debug, Serialize)]
pub struct Project {
    #[serde(flatten)]
    location: Location,
    document: Document,
    journal: Journal,
    question: String,
    revision: i64,
}

pub struct Storage {
    directory: PathBuf,
    active: std::sync::Mutex<Option<runs::Active>>,
    comparison: std::sync::Mutex<Option<runs::Comparison>>,
    drafts: std::sync::Mutex<drafts::Session>,
    selections: std::sync::Mutex<selections::Files>,
    pdfs: std::sync::Mutex<pdf::Grants>,
    last_output: reveal::LastOutput,
}

fn registry_error(error: rusqlite::Error) -> String {
    format!("Could not access the project list. {error}")
}

fn read_location(row: &Row<'_>) -> rusqlite::Result<Location> {
    Ok(Location {
        id: row.get("id")?,
        title: row.get("title")?,
        folder: row.get("folder")?,
    })
}

fn lookup(registry: &Connection, id: &str) -> Result<Location, String> {
    registry
        .query_row(
            "SELECT id, title, folder FROM locations WHERE id = ?1",
            [id],
            read_location,
        )
        .map_err(registry_error)
}

fn project_path(folder: &str) -> Result<PathBuf, String> {
    let path = Path::new(folder);
    if !path.is_absolute() || !path.is_dir() {
        return Err("Choose an existing project folder using its full path.".into());
    }
    Ok(path.join(PROJECT_DB))
}

fn open_database(folder: &str, flags: OpenFlags) -> Result<Connection, String> {
    // Neither opening nor saving a moved project may create a replacement file.
    let path = project_path(folder)?;
    Connection::open_with_flags(path, flags).map_err(|error| {
        format!(
            "Cannot open {PROJECT_DB} in {folder}. Check permissions or locate the folder. {error}"
        )
    })
}

fn read_project(db: &Connection, mut location: Location) -> Result<Project, String> {
    let (document, revision) = read_snapshot(db)?;
    if document.id != location.id {
        return Err("This folder contains a different project. Locate the original folder.".into());
    }
    let journal = Journal::read(db)?;
    location.title = journal.display_title(&document);
    Ok(Project {
        location,
        journal,
        question: document.root().objective.clone(),
        document,
        revision,
    })
}

impl Storage {
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            active: Default::default(),
            comparison: Default::default(),
            drafts: Default::default(),
            selections: Default::default(),
            pdfs: Default::default(),
            last_output: Default::default(),
        }
    }

    // Installing an update can exit without a window close event on Windows.
    pub fn check_restart(&self) -> Result<(), String> {
        let busy = "Finish active work and comparisons before updating.";
        if self.comparison.try_lock().map_err(|_| busy)?.is_some()
            || self.active.try_lock().map_err(|_| busy)?.is_some()
            || self.generating()?
        {
            return Err(busy.into());
        }
        Ok(())
    }

    fn registry(&self) -> Result<Connection, String> {
        fs::create_dir_all(&self.directory)
            .map_err(|error| format!("Could not create the project list folder. {error}"))?;
        let db =
            Connection::open(self.directory.join("registry.sqlite3")).map_err(registry_error)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS locations (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, folder TEXT NOT NULL UNIQUE
            ) STRICT;",
        )
        .map_err(registry_error)?;
        Ok(db)
    }

    pub fn list(&self) -> Result<Vec<Location>, String> {
        let db = self.registry()?;
        let mut query = db
            .prepare("SELECT id, title, folder FROM locations ORDER BY rowid")
            .map_err(registry_error)?;
        let rows = query.query_map([], read_location).map_err(registry_error)?;
        rows.collect::<rusqlite::Result<_>>()
            .map_err(registry_error)
    }

    pub fn create(
        &self,
        folder: String,
        title: String,
        question: String,
    ) -> Result<Project, String> {
        let title = title.trim().to_owned();
        if title.is_empty() || question.trim().is_empty() {
            return Err("Enter a project name and a root question.".into());
        }
        self.install(folder, Document::new(title, question))
    }

    fn install(&self, folder: String, document: Document) -> Result<Project, String> {
        self.install_with_history(folder, document, Vec::new(), Journal::default(), false)
    }

    fn install_with_history(
        &self,
        folder: String,
        mut document: Document,
        history: Vec<Run>,
        journal: Journal,
        first_submission: bool,
    ) -> Result<Project, String> {
        document.validate()?;
        document.id = if first_submission {
            journal
                .turns
                .first()
                .ok_or("Missing initial question.")?
                .id
                .clone()
        } else {
            Uuid::new_v4().to_string()
        };
        let path = project_path(&folder)?;
        for suffix in ["", "-journal", "-wal", "-shm"] {
            if Path::new(&folder)
                .join(format!("{PROJECT_DB}{suffix}"))
                .exists()
            {
                return Err("Project files already exist here. Choose another folder.".into());
            }
        }
        let location = Location {
            id: document.id.clone(),
            title: journal.display_title(&document),
            folder,
        };
        // Stage beside the destination so failure leaves no partially initialized database.
        let staged = NamedTempFile::new_in(&location.folder)
            .map_err(|error| format!("Choose a folder where you can write files. {error}"))?
            .into_temp_path();
        write_snapshot(&staged, &document, 1, history, &journal)?;

        let mut db = self.registry()?;
        let tx = db.transaction().map_err(registry_error)?;
        tx.execute(
            "INSERT INTO locations (id, title, folder) VALUES (?1, ?2, ?3)",
            params![location.id, location.title, location.folder],
        )
        .map_err(|error| format!("Could not add this folder to the project list. {error}"))?;
        staged
            .persist_noclobber(&path)
            .map_err(|error| format!("Cannot create {PROJECT_DB} here. {error}"))?;
        if let Err(error) = tx.commit() {
            fs::remove_file(&path).map_err(|cleanup| {
                format!(
                    "Project registration failed ({error}). A file remains at {}. {cleanup}",
                    path.display()
                )
            })?;
            return Err(registry_error(error));
        }
        Ok(Project {
            location,
            journal,
            question: document.root().objective.clone(),
            document,
            revision: 1,
        })
    }

    pub fn open(&self, id: String) -> Result<Project, String> {
        let location = lookup(&self.registry()?, &id)?;
        let db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let snapshot = db.unchecked_transaction().map_err(registry_error)?;
        read_project(&snapshot, location)
    }

    pub fn locate(&self, id: String, folder: String) -> Result<Project, String> {
        let mut registry = self.registry()?;
        let tx = registry
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(registry_error)?;
        let mut location = lookup(&tx, &id)?;
        let db = open_database(&folder, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        location.folder = folder;
        let snapshot = db.unchecked_transaction().map_err(registry_error)?;
        let project = read_project(&snapshot, location)?;
        tx.execute(
            "UPDATE locations SET folder = ?1, title = ?2 WHERE id = ?3",
            params![project.location.folder, project.location.title, id],
        )
        .map_err(registry_error)?;
        tx.commit().map_err(registry_error)?;
        Ok(project)
    }

    pub fn save(&self, id: String, revision: i64, question: String) -> Result<Project, String> {
        if question.trim().is_empty() {
            return Err("Enter a root question before saving.".into());
        }
        self.change(id, revision, |doc| {
            doc.edit_question(question);
            Ok(())
        })
    }

    pub fn save_document(
        &self,
        id: String,
        revision: i64,
        document: Document,
    ) -> Result<Project, String> {
        document.validate()?;
        self.change(id, revision, |previous| {
            if document.id != previous.id || document.root().id != previous.root().id {
                return Err("Cannot replace another project or move the root.".into());
            }
            review::changes(previous, &document)?;
            *previous = document;
            Ok(())
        })
    }

    fn change(
        &self,
        id: String,
        revision: i64,
        apply: impl FnOnce(&mut Document) -> Result<(), String>,
    ) -> Result<Project, String> {
        self.transaction(id, |_, project| {
            if revision != project.revision {
                return Err("The project changed since you opened it. Review the saved version before retrying.".into());
            }
            apply(&mut project.document)?;
            Ok(((), true))
        }).map(|(project, ())| project)
    }

    // A reply and its effects on project records must commit together. Run-only
    // updates (such as a rejected schedule) leave the project revision intact.
    fn transaction<T>(
        &self,
        id: String,
        operation: impl FnOnce(&Connection, &mut Project) -> Result<(T, bool), String>,
    ) -> Result<(Project, T), String> {
        let location = lookup(&self.registry()?, &id)?;
        let mut db = open_database(&location.folder, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let save_error =
            |error| format!("Could not save. Check folder permissions and retry. {error}");
        // Include the sidebar title in the same commit, even for a root rename.
        db.execute(
            "ATTACH DATABASE ?1 AS registry",
            [self.directory.join("registry.sqlite3").to_string_lossy()],
        )
        .map_err(save_error)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(save_error)?;
        let mut project = read_project(&tx, location)?;
        let (result, changed) = operation(&tx, &mut project)?;
        let label = project.journal.display_title(&project.document);
        if !changed {
            if project.location.title != label {
                tx.execute(
                    "UPDATE registry.locations SET title=?1 WHERE id=?2 AND folder=?3",
                    params![label, id, project.location.folder],
                )
                .map_err(save_error)?;
                project.location.title = label;
            }
            tx.commit().map_err(save_error)?;
            return Ok((project, result));
        }
        project.document.validate()?;
        project.revision += 1;
        project.location.title = label;
        project
            .question
            .clone_from(&project.document.root().objective);
        replace_records(&tx, &project.document, project.revision).map_err(save_error)?;
        if tx
            .execute(
                "UPDATE registry.locations SET title=?1 WHERE id=?2 AND folder=?3",
                params![project.location.title, id, project.location.folder],
            )
            .map_err(save_error)?
            != 1
        {
            return Err("The project moved while saving. Reopen it and try again.".into());
        }
        tx.commit().map_err(save_error)?;
        Ok((project, result))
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

    #[test]
    fn same_titles_and_local_root_ids_are_independent_across_restarts() {
        let tmp = tempdir().unwrap();
        let registry = tmp.path().join("workspace");
        let first = folder(tmp.path(), "A — Δ");
        let second = folder(tmp.path(), "B");
        let storage = Storage::new(registry.clone());
        assert!(storage.list().unwrap().is_empty());
        let a = storage
            .create(first, "Study".into(), "First?".into())
            .unwrap();
        let b = storage
            .create(second, "Study".into(), "Second?".into())
            .unwrap();
        assert_ne!(a.location.id, b.location.id);
        let id = a.location.id;
        let latest = storage
            .save(id.clone(), a.revision, "Revised?".into())
            .unwrap();
        drop(storage);

        let reopened = Storage::new(registry);
        assert_eq!(reopened.list().unwrap().len(), 2);
        let conflict = reopened
            .save(id.clone(), a.revision, "Old edit?".into())
            .unwrap_err();
        assert!(conflict.contains("changed"));
        let saved = reopened.open(id).unwrap();
        assert_eq!(saved.question, "Revised?");
        assert_eq!(saved.revision, latest.revision);
        assert_eq!(reopened.open(b.location.id).unwrap().question, "Second?");
    }

    #[test]
    fn missing_and_replaced_folders_require_matching_identity() {
        let tmp = tempdir().unwrap();
        let storage = Storage::new(tmp.path().join("workspace"));
        let original = folder(tmp.path(), "A");
        let moved = tmp.path().join("moved");
        let other = folder(tmp.path(), "B");
        let a = storage
            .create(original.clone(), "Study".into(), "First?".into())
            .unwrap();
        let b = storage
            .create(other.clone(), "Study".into(), "Second?".into())
            .unwrap();
        let id = a.location.id;
        fs::rename(&original, &moved).unwrap();
        assert!(storage.open(id.clone()).is_err());
        assert!(!Path::new(&original).exists());
        fs::create_dir(&original).unwrap();
        assert!(storage
            .save(id.clone(), a.revision, "Edit?".into())
            .is_err());
        assert!(storage.locate(id.clone(), original.clone()).is_err());
        assert!(!Path::new(&original).join(PROJECT_DB).exists());
        assert!(storage.locate(id.clone(), other.clone()).is_err());
        assert_eq!(storage.list().unwrap()[0].folder, original);

        // Even a valid database at the old path can belong to a different project.
        fs::remove_dir(&original).unwrap();
        fs::rename(&other, &original).unwrap();
        assert!(storage.open(id.clone()).is_err());
        assert!(storage
            .save(id.clone(), a.revision, "Edit?".into())
            .is_err());
        fs::rename(&original, &other).unwrap();
        let moved = moved.to_str().unwrap().to_owned();
        storage.locate(id.clone(), moved.clone()).unwrap();
        assert_eq!(storage.list().unwrap().len(), 2);
        assert_eq!(storage.list().unwrap()[0].folder, moved);
        assert_eq!(storage.open(id).unwrap().question, "First?");
        assert_eq!(storage.open(b.location.id).unwrap().question, "Second?");
    }

    #[test]
    fn failed_creation_preserves_existing_files_and_leaves_no_entry() {
        let tmp = tempdir().unwrap();
        let registry = tmp.path().join("workspace");
        let storage = Storage::new(registry.clone());
        let destination = folder(tmp.path(), "destination");
        let existing = Path::new(&destination).join(PROJECT_DB);
        fs::write(&existing, b"preserve").unwrap();
        let create = || storage.create(destination.clone(), "Title".into(), "Question?".into());
        assert!(create().is_err());
        assert_eq!(fs::read(&existing).unwrap(), b"preserve");
        fs::remove_file(existing).unwrap();

        // Make registration fail after staging a complete database, then retry.
        fs::write(&registry, b"blocked").unwrap();
        assert!(create().is_err());
        assert_eq!(fs::read_dir(&destination).unwrap().count(), 0);
        fs::remove_file(&registry).unwrap();
        assert!(storage.list().unwrap().is_empty());
        create().unwrap();
        assert!(create().is_err());
        assert_eq!(storage.list().unwrap().len(), 1);
    }

    #[test]
    fn write_failure_rolls_back_the_revision_and_allows_retry() {
        let tmp = tempdir().unwrap();
        let storage = Storage::new(tmp.path().join("workspace"));
        let destination = folder(tmp.path(), "project");
        let initial = storage
            .create(destination.clone(), "Study".into(), "First?".into())
            .unwrap();
        let id = initial.location.id;
        let db = open_database(&destination, OpenFlags::SQLITE_OPEN_READ_WRITE).unwrap();
        db.execute_batch(
            "CREATE TRIGGER fail_write AFTER INSERT ON items
             BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;",
        )
        .unwrap();
        let save = || storage.save(id.clone(), initial.revision, "Edited?".into());
        assert!(save().unwrap_err().contains("simulated failure"));
        assert_eq!(storage.open(id.clone()).unwrap().question, "First?");
        db.execute_batch("DROP TRIGGER fail_write").unwrap();
        save().unwrap();
        assert_eq!(storage.open(id.clone()).unwrap().question, "Edited?");
    }
}
