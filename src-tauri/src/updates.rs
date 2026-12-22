//! Keep the release URL, signature and verified bytes on the native side.
//! Only the version the researcher saw can be downloaded or installed.
use crate::Storage;
use semver::Version;
use serde::Serialize;
use std::time::Duration;
use tauri::{
    ipc::Channel,
    utils::{config::BundleType, platform::bundle_type},
    AppHandle, Manager, State,
};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tokio::sync::Mutex;

const BUSY: &str = "Another update operation is in progress.";
const CHANGED: &str = "The available update changed. Check again before updating.";
const RELEASES: &str = "https://github.com/JaydevSR/r3lemma/releases/download";

struct Pending {
    update: Update,
    bytes: Option<Vec<u8>>,
}

#[derive(Default)]
pub struct Updates(Mutex<Option<Pending>>);

#[derive(Serialize)]
pub struct Check {
    current: String,
    available: Option<Release>,
    unavailable: Option<&'static str>,
}

#[derive(Serialize)]
struct Release {
    version: String,
    notes: Option<String>,
}

fn package(bundle: Option<BundleType>, arch: &str) -> Option<String> {
    let arch = match arch {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        _ => return None,
    };
    Some(match bundle? {
        BundleType::Nsis if arch == "x64" => "windows-x64-setup.exe".into(),
        BundleType::App => format!("macos-{arch}.app.tar.gz"),
        BundleType::Deb => format!("linux-{arch}.deb"),
        BundleType::Rpm => format!("linux-{arch}.rpm"),
        _ => return None,
    })
}

fn newer(current: &Version, next: &Version) -> bool {
    next.pre.is_empty() && next.build.is_empty() && next.cmp_precedence(current).is_gt()
}

fn validate(update: &Update, package: &str) -> Result<(), String> {
    let version = &update.version;
    let url = format!("{RELEASES}/v{version}/r3lemma-v{version}-{package}");
    if update.download_url.as_str() != url || update.signature.trim().is_empty() {
        return Err("The release does not have a signed package for this installation.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<Check, String> {
    let mut pending = updates.0.try_lock().map_err(|_| BUSY)?;
    let mut result = Check {
        current: app.package_info().version.to_string(),
        available: None,
        unavailable: None,
    };
    let config = &app.config().plugins.0["updater"];
    if config["pubkey"]
        .as_str()
        .is_none_or(|key| key.trim().is_empty())
    {
        result.unavailable = Some(
            "This build has no update signing key. Use a release configured for signed updates.",
        );
        return Ok(result);
    }
    // A portable ZIP must never silently become a separate NSIS installation.
    let Some(package) = package(bundle_type(), std::env::consts::ARCH) else {
        result.unavailable = Some("In-app updates require an installed release. Portable copies and unpackaged builds stay unchanged.");
        return Ok(result);
    };
    // Tauri reports App even for a standalone macOS executable.
    #[cfg(target_os = "macos")]
    if !std::env::current_exe().is_ok_and(|path| {
        path.parent().is_some_and(|dir| {
            dir.ends_with("Contents/MacOS")
                && dir
                    .ancestors()
                    .nth(2)
                    .and_then(|root| root.extension())
                    .is_some_and(|ext| ext == "app")
        })
    }) {
        result.unavailable = Some("Open the installed r3lemma.app to check for updates.");
        return Ok(result);
    }

    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(15))
        .configure_client(|client| client.https_only(true))
        .version_comparator(|current, release| newer(&current, &release.version))
        .build()
        .map_err(|_| "Could not configure the update service.")?;
    let found = updater.check().await.map_err(|error| match error {
        Error::TargetsNotFound(_) | Error::TargetNotFound(_) => {
            "This release has no update for your platform."
        }
        Error::ReleaseNotFound => "GitHub has no update manifest available. Try again later.",
        _ => "Could not check for updates. Check your connection and try again.",
    })?;
    if let Some(mut update) = found {
        validate(&update, &package)?;
        update.timeout = Some(Duration::from_secs(300));
        result.available = Some(Release {
            version: update.version.clone(),
            notes: update
                .body
                .as_ref()
                .map(|text| text.chars().take(2000).collect()),
        });
        *pending = Some(Pending {
            update,
            bytes: None,
        });
    } else {
        *pending = None;
    }
    Ok(result)
}

fn download_error(error: Error) -> &'static str {
    match error {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => {
            "The update signature or version could not be verified. Nothing was installed."
        }
        _ => "Could not download the update. Check your connection and try again.",
    }
}

#[tauri::command]
pub async fn download_app_update(
    updates: State<'_, Updates>,
    version: String,
    progress: Channel<u8>,
) -> Result<(), String> {
    let mut pending = updates.0.try_lock().map_err(|_| BUSY)?;
    let item = pending
        .as_mut()
        .filter(|p| p.update.version == version)
        .ok_or(CHANGED)?;
    let mut received = 0u64;
    let mut last = 0;
    let bytes = item
        .update
        .download(
            |size, total| {
                received += size as u64;
                if let Some(total) = total.filter(|n| *n > 0) {
                    let percent = (received * 100 / total).min(99) as u8;
                    if percent > last {
                        last = percent;
                        let _ = progress.send(percent);
                    }
                }
            },
            || {
                let _ = progress.send(100);
            },
        )
        .await
        .map_err(download_error)?;
    // download() completes only after verification, including the signed version.
    item.bytes = Some(bytes);
    Ok(())
}

// Silent NSIS can close every process using this installation. Ask the same
// Windows service it uses, including processes outside this webview profile.
#[cfg(windows)]
fn check_other_windows() -> Result<(), &'static str> {
    use std::{os::windows::ffi::OsStrExt, ptr::null};
    use windows_sys::Win32::{
        Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS},
        System::RestartManager::*,
    };

    let failed = "Could not check for other running copies. Try again before updating.";
    let path: Vec<u16> = std::env::current_exe()
        .map_err(|_| failed)?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    let mut key = [0; CCH_RM_SESSION_KEY as usize + 1];
    let mut session = 0;
    let mut info = RM_PROCESS_INFO::default();
    let (mut needed, mut count, mut reasons) = (0, 1, 0);
    // SAFETY: path is NUL-terminated. Both buffers are live and sized for the
    // session key and one process. More than one process always blocks handoff.
    let result = unsafe {
        if RmStartSession(&mut session, 0, key.as_mut_ptr()) != ERROR_SUCCESS {
            return Err(failed);
        }
        let registered = RmRegisterResources(session, 1, &path.as_ptr(), 0, null(), 0, null());
        let result = if registered == ERROR_SUCCESS {
            RmGetList(session, &mut needed, &mut count, &mut info, &mut reasons)
        } else {
            registered
        };
        RmEndSession(session);
        result
    };
    match result {
        ERROR_SUCCESS if count == 0 || info.Process.dwProcessId == std::process::id() => Ok(()),
        ERROR_SUCCESS | ERROR_MORE_DATA => Err("Close other r3lemma windows before updating."),
        _ => Err(failed),
    }
}

#[tauri::command]
pub async fn install_app_update(app: AppHandle, version: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let updates = app.state::<Updates>();
        let pending = updates.0.try_lock().map_err(|_| BUSY)?;
        let item = pending
            .as_ref()
            .filter(|p| p.update.version == version)
            .ok_or(CHANGED)?;
        let bytes = item
            .bytes
            .as_ref()
            .ok_or("Download the update before installing it.")?;
        app.state::<Storage>().check_restart()?;
        #[cfg(windows)]
        check_other_windows()?;
        // Tauri verifies the bytes again, then hands off to quiet NSIS on Windows.
        item.update
            .install(bytes)
            .map_err(|e| format!("Could not install the update. {e}"))?;
        // A successful Windows handoff exits the process. Other hosts return here.
        app.restart()
    })
    .await
    .map_err(|_| "Update interrupted. Please try again.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};

    #[cfg(windows)]
    #[test]
    fn another_copy_of_the_executable_blocks_silent_setup() {
        use std::process::{Command, Stdio};
        const CHILD: &str = "R3LEMMA_TEST_SECOND_WINDOW";
        if std::env::var_os(CHILD).is_some() {
            std::io::stdin().read_line(&mut String::new()).unwrap();
            return;
        }
        check_other_windows().unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "updates::tests::another_copy_of_the_executable_blocks_silent_setup",
            ])
            .env(CHILD, "1")
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        let check = check_other_windows();
        // wait() closes the child's stdin, letting the second instance exit.
        assert!(child.wait().unwrap().success());
        assert_eq!(check, Err("Close other r3lemma windows before updating."));
        check_other_windows().unwrap();
    }

    #[test]
    fn only_newer_stable_versions_are_offered() {
        let current = Version::new(1, 9, 0);
        for value in ["1.8.9", "1.9.0", "1.9.0+build", "2.0.0-beta.1"] {
            assert!(!newer(&current, &value.parse().unwrap()));
        }
        assert!(newer(&current, &Version::new(1, 10, 0)));
    }

    #[test]
    fn match_the_installed_package_and_architecture() {
        assert_eq!(package(None, "x86_64"), None);
        assert_eq!(package(Some(BundleType::Nsis), "aarch64"), None);
        for (bundle, arch, file) in [
            (BundleType::Nsis, "x86_64", "windows-x64-setup.exe"),
            (BundleType::App, "aarch64", "macos-arm64.app.tar.gz"),
            (BundleType::Deb, "x86_64", "linux-x64.deb"),
            (BundleType::Rpm, "aarch64", "linux-arm64.rpm"),
        ] {
            assert_eq!(package(Some(bundle), arch).as_deref(), Some(file));
        }
    }

    #[test]
    fn only_the_signed_version_and_expected_release_asset_are_accepted() {
        // A disposable test key signed this short text with Tauri's --app-version 2.0.0.
        let key = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDcxMzdCNENCMjdCMDA3NUYKUldSZkI3QW55N1EzY1JkOXFxMHFkWGlFTkE2SWFxSC9ZUXN1WU9VS21FdVZVY1BpaWFMMklrNUQK";
        let signature = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSZkI3QW55N1EzY2JDc010NVEzZCtrTGQ2cmp6TGNPMmU2MGI4VEhMeTh2Z1p1QW8zU1E3ZVJwQ3h6ZHNDVjY1bThhOU1EUVhaR21iSGNyMGhVeTNTZTU1d25LM1czWndvPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3ODg4MzI5CWZpbGU6cGF5bG9hZAl2ZXJzaW9uOjIuMC4wCnlJVjloekpKdy9HNWFPbnlhckpnZ0NJYmZlSXB5Y0JHZEE4ZHRyWTd6dEhYam9FMTEvck9mMmFOZTZvbXVlRlBNVUJJWTVFYktOTS8rcVdpY1d5MURRPT0K";
        let mut context = mock_context(noop_assets());
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let mut updater = config["plugins"]["updater"].clone();
        assert_eq!(updater["requireSignedVersion"], true);
        assert_eq!(updater["windows"]["installMode"], "quiet");
        updater["pubkey"] = key.into();
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), updater);
        let app = mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap();
        let updater = app
            .updater_builder()
            .target("windows-x86_64")
            .build()
            .unwrap();
        let mut update = updater.restore_update(json!({
            "version": "2.0.0",
            "platforms": { "windows-x86_64": {
                "signature": signature,
                "url": "https://github.com/JaydevSR/r3lemma/releases/download/v2.0.0/r3lemma-v2.0.0-windows-x64-setup.exe"
            }}
        })).unwrap().unwrap();
        validate(&update, "windows-x64-setup.exe").unwrap();
        assert!(validate(&update, "linux-x64.rpm").is_err());
        let bytes = b"r3lemma updater test";
        update.verify(bytes).unwrap();
        assert!(update.verify(b"changed").is_err());
        update.version = "3.0.0".into();
        assert!(matches!(
            update.verify(bytes),
            Err(Error::SignedVersionMismatch { .. })
        ));
        assert!(validate(&update, "windows-x64-setup.exe").is_err());
    }
}
