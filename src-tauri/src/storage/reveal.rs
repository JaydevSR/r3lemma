use super::{backup, lookup, open_database, Storage, PROJECT_DB};
use rusqlite::OpenFlags;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LocationKind {
    Project,
    Export,
    Backup,
}

// The only save result the single workspace window can still be showing.
// A successful save remains successful even if the file manager is unavailable.
#[derive(Default)]
pub(super) struct LastOutput(std::sync::Mutex<Option<(String, String, LocationKind)>>);

impl LastOutput {
    pub(super) fn remember(&self, id: &str, path: &str, kind: LocationKind) {
        if let Ok(mut output) = self.0.lock() {
            *output = Some((id.into(), path.into(), kind));
        }
    }

    fn matches(&self, id: &str, path: &str, kind: LocationKind) -> bool {
        self.0.lock().is_ok_and(|output| {
            output.as_ref().is_some_and(|(owner, saved, saved_kind)| {
                owner == id && saved == path && *saved_kind == kind
            })
        })
    }
}

impl Storage {
    pub fn reveal(&self, id: &str, displayed: &str, kind: LocationKind) -> Result<(), String> {
        let path = Path::new(displayed);
        if kind == LocationKind::Project {
            let registered = lookup(&self.registry()?, id)?;
            if registered.folder != displayed || !path.join(PROJECT_DB).is_file() {
                return Err(
                    "The project folder moved or is missing. Use Locate project to reconnect it."
                        .into(),
                );
            }
        } else if !self.last_output.matches(id, displayed, kind) {
            return Err(
                "This location no longer matches the completed save. Check the displayed path."
                    .into(),
            );
        }
        let file = kind == LocationKind::Export;
        let present = path.is_absolute()
            && std::fs::symlink_metadata(path).is_ok_and(|meta| {
                !backup::linked(&meta) && if file { meta.is_file() } else { meta.is_dir() }
            });
        if !present {
            return Err(
                "This location is missing or has changed. Check the displayed path.".into(),
            );
        }
        // A registered folder can be replaced by a different project with
        // the same name. Check identity without creating or changing a file.
        if !file {
            let same_project = open_database(displayed, OpenFlags::SQLITE_OPEN_READ_ONLY)
                .is_ok_and(|db| {
                    db.query_row("SELECT id FROM project", [], |row| row.get::<_, String>(0))
                        .is_ok_and(|owner| owner == id)
                });
            if !same_project {
                return Err(match kind {
                    LocationKind::Project => "This folder no longer contains the expected project. Use Locate project to reconnect it.",
                    _ => "The saved backup is missing or has changed. Check the displayed folder.",
                }.into());
            }
        }
        if show(path, file) {
            Ok(())
        } else {
            Err(
                "Could not open the file manager. Copy the path and open its folder manually."
                    .into(),
            )
        }
    }
}

#[cfg(windows)]
fn show(path: &Path, file: bool) -> bool {
    use std::{os::windows::ffi::OsStrExt, ptr};
    use windows_sys::Win32::{
        System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
        UI::{
            Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems, ShellExecuteW},
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
    };
    let wide: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: the terminated path outlives the shell calls. Balance each
    // successful COM initialization and release the shell's item list once.
    unsafe {
        if CoInitializeEx(ptr::null(), COINIT_APARTMENTTHREADED as u32) < 0 {
            return false;
        }
        let opened = if file {
            let item = ILCreateFromPathW(wide.as_ptr());
            if item.is_null() {
                false
            } else {
                // A zero item count selects this item in its parent. Never
                // pass an exported file to the shell's default open handler.
                let result = SHOpenFolderAndSelectItems(item, 0, ptr::null(), 0);
                ILFree(item);
                result >= 0
            }
        } else {
            ShellExecuteW(
                ptr::null_mut(),
                windows_sys::core::w!("explore"),
                wide.as_ptr(),
                ptr::null(),
                ptr::null(),
                SW_SHOWNORMAL,
            ) as isize
                > 32
        };
        CoUninitialize();
        opened
    }
}

#[cfg(target_os = "macos")]
fn show(path: &Path, file: bool) -> bool {
    let mut command = std::process::Command::new("/usr/bin/open");
    if file {
        command.arg("-R");
    }
    command.arg(path).status().is_ok_and(|s| s.success())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn show(path: &Path, file: bool) -> bool {
    use std::process::Command;
    if file {
        if let Ok(uri) = tauri::Url::from_file_path(path) {
            let items = format!("array:string:{}", uri.as_str().replace(',', "%2C"));
            if Command::new("dbus-send")
                .args([
                    "--session",
                    "--print-reply",
                    "--reply-timeout=2000",
                    "--dest=org.freedesktop.FileManager1",
                    "/org/freedesktop/FileManager1",
                    "org.freedesktop.FileManager1.ShowItems",
                    &items,
                    "string:",
                ])
                .output()
                .is_ok_and(|o| o.status.success())
            {
                return true;
            }
        }
    }
    let folder = if file { path.parent() } else { Some(path) };
    folder.is_some_and(|p| {
        Command::new("xdg-open")
            .arg(p)
            .status()
            .is_ok_and(|s| s.success())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_a_registered_project_or_the_completed_output_can_be_shown() {
        let root = tempfile::tempdir().unwrap();
        let storage = Storage::new(root.path().join("registry"));
        let directory = root.path().join("A — Δ");
        std::fs::create_dir(&directory).unwrap();
        let folder = directory.to_str().unwrap();
        let project = storage
            .create(folder.into(), "Case".into(), "Why?".into())
            .unwrap();
        let id = project.location.id;
        let dest = root.path().join("my export Δ.json");
        let path = dest.to_str().unwrap();
        assert!(storage.reveal(&id, path, LocationKind::Export).is_err());
        storage.export(id.clone(), path.to_owned()).unwrap();
        assert!(storage.last_output.matches(&id, path, LocationKind::Export));
        assert!(storage.reveal("other", path, LocationKind::Export).is_err());
        assert!(storage.reveal(&id, folder, LocationKind::Export).is_err());
        assert!(storage.reveal(&id, path, LocationKind::Backup).is_err());
        assert!(storage.reveal(&id, path, LocationKind::Project).is_err());
        std::fs::rename(&dest, root.path().join("moved.json")).unwrap();
        assert!(storage
            .reveal(&id, path, LocationKind::Export)
            .unwrap_err()
            .contains("missing"));
        std::fs::rename(&directory, root.path().join("moved")).unwrap();
        assert!(storage
            .reveal(&id, folder, LocationKind::Project)
            .unwrap_err()
            .contains("Locate project"));
        // Simulate replacing the old path with a different project's database.
        let other = root.path().join("other");
        std::fs::create_dir(&other).unwrap();
        storage
            .create(other.to_str().unwrap().into(), "Case".into(), "Why?".into())
            .unwrap();
        std::fs::rename(&other, &directory).unwrap();
        assert!(storage
            .reveal(&id, folder, LocationKind::Project)
            .unwrap_err()
            .contains("expected project"));
    }
}
