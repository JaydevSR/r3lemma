//! Like T3 Code's ProviderAuthService, leave authentication to the native
//! provider. Neither the login interaction nor account details enter the UI.
use super::{capture, command, locate, UNAVAILABLE};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};

const FAILED: &str = "The account command failed. Check the CLI and try again.";
const CANCELED: &str = "Sign-in canceled.";
const TIMED_OUT: &str = "Sign-in timed out. Check account status before retrying.";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(600);

struct Operation {
    login: Option<String>,
    cancel: Arc<AtomicBool>,
}

static ACTIVE: Mutex<Option<Operation>> = Mutex::new(None);

pub fn account(provider: &str, action: &str) -> Result<String, String> {
    account_with(provider, action, locate)
}

pub(super) fn account_with(
    provider: &str,
    action: &str,
    resolve: impl FnOnce(&str) -> Option<PathBuf>,
) -> Result<String, String> {
    if !matches!(provider, "codex" | "claude")
        || !matches!(action, "status" | "login" | "logout" | "cancel")
    {
        return Err("Unsupported account action.".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        if action == "cancel" {
            if let Some(op) = active
                .as_ref()
                .filter(|op| op.login.as_deref() == Some(provider))
            {
                op.cancel.store(true, Ordering::Release);
                return Ok("unknown".into());
            }
            return Err(
                "No matching sign-in is active. Check sign-in or try canceling again.".into(),
            );
        }
        if active.is_some() {
            return Err("Finish the current account operation first.".into());
        }
        *active = Some(Operation {
            login: (action == "login").then(|| provider.to_owned()),
            cancel: cancel.clone(),
        });
    }
    let result = resolve(provider)
        .ok_or(UNAVAILABLE)
        .and_then(|exe| perform(&exe, provider, action, &cancel));
    *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    result.map(str::to_owned).map_err(str::to_owned)
}

fn perform(
    exe: &Path,
    provider: &str,
    action: &str,
    cancel: &AtomicBool,
) -> Result<&'static str, &'static str> {
    let dir = tempfile::tempdir().map_err(|_| FAILED)?;
    let claude = provider == "claude";
    let make = |args: &[&str]| {
        let mut cmd = command(exe, dir.path());
        cmd.args(args);
        cmd
    };
    let read = |cmd| {
        capture(cmd, "", cancel, Duration::from_secs(15), 64 * 1024).map_err(|_| {
            if cancel.load(Ordering::Acquire) {
                CANCELED
            } else {
                FAILED
            }
        })
    };
    match action {
        "login" => {
            if cancel.load(Ordering::Acquire) {
                return Err(CANCELED);
            }
            login(
                make(if claude {
                    &["auth", "login"]
                } else {
                    &["login"]
                }),
                cancel,
            )?;
        }
        "logout" => {
            let result = read(make(if claude {
                &["auth", "logout"]
            } else {
                &["logout"]
            }))?;
            if !result.status.success() {
                return Err(FAILED);
            }
        }
        _ => {}
    }
    let status = read(make(if claude {
        &["auth", "status", "--json"]
    } else {
        &["login", "status"]
    }))?;
    Ok(parse_status(claude, &status))
}

fn parse_status(claude: bool, output: &Output) -> &'static str {
    let logged_in = if claude {
        #[derive(serde::Deserialize)]
        struct Status {
            #[serde(rename = "loggedIn")]
            logged_in: bool,
        }
        serde_json::from_slice::<Status>(&output.stdout)
            .ok()
            .map(|s| s.logged_in)
    } else {
        [&output.stderr, &output.stdout].iter().find_map(|bytes| {
            String::from_utf8_lossy(bytes)
                .lines()
                .find_map(|line| match line.trim() {
                    "Not logged in" => Some(false),
                    text if text == "Logged in" || text.starts_with("Logged in using ") => {
                        Some(true)
                    }
                    _ => None,
                })
        })
    };
    match (output.status.code(), logged_in) {
        (Some(0), Some(true)) => "signedIn",
        (Some(1), Some(false)) => "signedOut",
        _ => "unknown",
    }
}

#[cfg(windows)]
fn login(cmd: Command, cancel: &AtomicBool) -> Result<(), &'static str> {
    use std::os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    };
    use windows_sys::Win32::{
        Foundation::{WAIT_OBJECT_0, WAIT_TIMEOUT},
        System::Threading::*,
    };
    // Let Windows create all three console handles. Inheriting the GUI
    // process's null handles or test runner pipes breaks interactive login.
    let program: Vec<_> = cmd.get_program().encode_wide().chain([0]).collect();
    let cwd: Vec<_> = cmd
        .get_current_dir()
        .ok_or(FAILED)?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    let mut line = vec![b'"' as u16];
    line.extend(cmd.get_program().encode_wide());
    line.push(b'"' as u16);
    // Only the literal words "auth" and "login" can reach this loop.
    for arg in cmd.get_args() {
        line.push(b' ' as u16);
        line.extend(arg.encode_wide());
    }
    line.push(0);
    let mut env = Vec::new();
    for (key, value) in cmd.get_envs() {
        env.extend(key.encode_wide());
        env.push(b'=' as u16);
        env.extend(value.ok_or(FAILED)?.encode_wide());
        env.push(0);
    }
    env.push(0);
    let startup = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let mut info = PROCESS_INFORMATION::default();
    // SAFETY: strings are nul-terminated, environment doubly so. All buffers
    // remain live during creation. Own each returned handle exactly once.
    let (process, thread) = unsafe {
        if CreateProcessW(
            program.as_ptr(),
            line.as_mut_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            CREATE_NEW_CONSOLE | CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED,
            env.as_ptr().cast(),
            cwd.as_ptr(),
            &startup,
            &mut info,
        ) == 0
        {
            return Err(FAILED);
        }
        (
            OwnedHandle::from_raw_handle(info.hProcess),
            OwnedHandle::from_raw_handle(info.hThread),
        )
    };
    let handle = process.as_raw_handle();
    // SAFETY: both owned handles stay live until after the final wait.
    unsafe {
        let job = super::own_process_tree(&process, true);
        if job.is_err() || ResumeThread(thread.as_raw_handle()) == u32::MAX {
            TerminateProcess(handle, 1);
            return Err(FAILED);
        }
        let start = Instant::now();
        loop {
            match WaitForSingleObject(handle, 50) {
                WAIT_OBJECT_0 => {
                    let mut code = 1;
                    return if GetExitCodeProcess(handle, &mut code) != 0 && code == 0 {
                        Ok(())
                    } else {
                        Err(FAILED)
                    };
                }
                WAIT_TIMEOUT => {}
                _ => return Err(FAILED),
            }
            if cancel.load(Ordering::Acquire) || start.elapsed() >= LOGIN_TIMEOUT {
                drop(job);
                WaitForSingleObject(handle, 1000);
                return Err(if cancel.load(Ordering::Acquire) {
                    CANCELED
                } else {
                    TIMED_OUT
                });
            }
        }
    }
}

#[cfg(not(windows))]
fn login(mut cmd: Command, cancel: &AtomicBool) -> Result<(), &'static str> {
    let mut child = cmd.spawn().map_err(|_| FAILED)?;
    let start = Instant::now();
    let reason = loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return if status.success() {
                    Ok(())
                } else {
                    Err(FAILED)
                }
            }
            Ok(None) => {}
            Err(_) => break FAILED,
        }
        if cancel.load(Ordering::Acquire) {
            break CANCELED;
        }
        if start.elapsed() >= LOGIN_TIMEOUT {
            break TIMED_OUT;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let _ = child.kill();
    let _ = child.wait();
    Err(reason)
}
