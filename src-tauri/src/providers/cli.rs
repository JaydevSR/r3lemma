//! Native, one-shot, text-only CLIs. Only the reviewed prompt goes to stdin.
//! Diagnostic streams can contain credentials and research text. Only return
//! fixed error categories to the run log.
use serde_json::Value;
use std::env;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

pub(super) mod auth;
mod catalog;
mod claude_probe;
mod codex_probe;
#[cfg(test)]
mod tests;

const RESTRICTED: &str =
    "Update this CLI to support restricted text-only work and structured replies.";
const INVALID: &str =
    "The CLI did not return a valid structured reply. Review the model and try again.";
const UNAVAILABLE: &str =
    "Install the native CLI on PATH and refresh providers. Command shims are unsupported.";
const CANCELLED: &str = "The CLI call was stopped.";
const TIMEOUT: Duration = Duration::from_secs(600);
const MAX_OUTPUT: u64 = 1_000_000;

const DISABLED: &[&str] = &[
    "shell_tool",
    "unified_exec",
    "shell_snapshot",
    "multi_agent",
    "multi_agent_v2",
    "apps",
    "plugins",
    "hooks",
    "image_generation",
    "browser_use",
    "browser_use_external",
    "computer_use",
    "memories",
    "code_mode",
    "code_mode_host",
    "view_image",
];
const CLAUDE_RESTRICTIONS: &[&str] = &[
    "--print",
    "--safe-mode",
    "--restricted",
    "--tools",
    "",
    "--disallowedTools",
    "mcp__*",
    "--strict-mcp-config",
    "--permission-mode",
    "dontAsk",
    "--no-chrome",
    "--disable-slash-commands",
    "--no-session-persistence",
];
const CLAUDE_OUTPUT: &[&str] = &["--output-format", "json", "--json-schema"];

fn locate(provider: &str) -> Option<PathBuf> {
    // Unit tests pass fixture paths explicitly. Even capability discovery
    // must not launch an installed CLI from the developer's PATH.
    if cfg!(test) || !matches!(provider, "codex" | "claude") {
        return None;
    }
    let file = format!("{provider}{}", env::consts::EXE_SUFFIX);
    env::split_paths(&env::var_os("PATH")?)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(&file))
        .find(|path| path.is_file())
}

pub(super) fn installed(provider: &str) -> bool {
    locate(provider).is_some()
}

pub(super) fn catalog(
    provider: &str,
    refresh: bool,
) -> Result<(Vec<super::Model>, String), String> {
    let exe = locate(provider).ok_or(UNAVAILABLE)?;
    let help = check(&exe, provider)?;
    Ok(catalog::discover(&exe, provider, &help, refresh))
}

// Keep help, feature lists and bundled model discovery isolated from the
// normal CLI sign-in, user configuration, project files and model cache.
fn inspect(exe: &Path, args: &[&str]) -> Result<String, String> {
    let dir = tempfile::tempdir().map_err(|_| "Cannot prepare CLI discovery.")?;
    let mut cmd = command(exe, dir.path());
    for key in [
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "CODEX_HOME",
        "CLAUDE_CONFIG_DIR",
    ] {
        cmd.env(key, dir.path());
    }
    cmd.args(args);
    // The full bundled catalog includes lengthy model instructions. Only
    // this specific offline command needs more space than ordinary replies.
    let limit = if args == ["debug", "models", "--bundled"] {
        8 * 1024 * 1024
    } else {
        256 * 1024
    };
    let bytes = execute(
        cmd,
        "",
        &AtomicBool::new(false),
        Duration::from_secs(6),
        limit,
    )
    .map_err(|_| "Unable to verify CLI capabilities. Check the installation and retry.")?;
    String::from_utf8(bytes).map_err(|_| "The CLI returned unreadable metadata.".into())
}

fn check(exe: &Path, provider: &str) -> Result<String, String> {
    let (help, flags): (_, &[&str]) = if provider == "codex" {
        (
            inspect(exe, &["exec", "--help"])?,
            &[
                "--config",
                "--disable",
                "--sandbox",
                "--skip-git-repo-check",
                "--ephemeral",
                "--ignore-user-config",
                "--no-subagents",
                "--output-schema",
            ],
        )
    } else {
        (inspect(exe, &["--help"])?, CLAUDE_RESTRICTIONS)
    };
    let advertised = |flag: &str| {
        help.split_whitespace()
            .any(|word| word.trim_end_matches(',') == flag)
    };
    if !advertised("--model")
        || flags
            .iter()
            .chain(if provider == "claude" {
                CLAUDE_OUTPUT
            } else {
                &[]
            })
            .any(|flag| flag.starts_with("--") && !advertised(flag))
    {
        return Err(RESTRICTED.into());
    }
    if provider == "codex" {
        let features = inspect(exe, &["features", "list"])?;
        if !DISABLED.iter().all(|feature| {
            features
                .lines()
                .any(|line| line.split_whitespace().next() == Some(*feature))
        }) {
            return Err(RESTRICTED.into());
        }
    }
    Ok(help)
}

pub fn quota() -> Vec<super::Window> {
    locate("codex")
        .and_then(|exe| codex_probe::probe(&exe, true))
        .and_then(|mut data| data.pop())
        .map(|r| super::usage::windows(&r))
        .unwrap_or_default()
}
pub(super) fn request(
    provider: &str,
    model: &str,
    effort: Option<&str>,
    priority: bool,
    prompt: &str,
    schema: &Value,
    cancel: &AtomicBool,
) -> Result<super::Report, String> {
    let exe = locate(provider).ok_or(UNAVAILABLE)?;
    send(
        &exe,
        provider,
        model,
        Options { effort, priority },
        prompt,
        schema,
        cancel,
    )
}

#[derive(Default)]
struct Options<'a> {
    effort: Option<&'a str>,
    priority: bool,
}

fn restrict_codex(cmd: &mut Command) {
    for feature in DISABLED {
        cmd.args(["--disable", feature]);
    }
    for setting in [
        "mcp_servers={}",
        "web_search=\"disabled\"",
        "project_doc_max_bytes=0",
        "skills.bundled.enabled=false",
        "skills.include_instructions=false",
    ] {
        cmd.args(["-c", setting]);
    }
}

fn send(
    exe: &Path,
    provider: &str,
    model: &str,
    options: Options<'_>,
    prompt: &str,
    schema: &Value,
    cancel: &AtomicBool,
) -> Result<super::Report, String> {
    // The caller already checked these choices against the selected model.
    // Keep even internal callers from inserting arbitrary config or flags.
    if options.priority && provider != "codex"
        || options
            .effort
            .is_some_and(|e| !catalog::levels(provider).contains(&e))
    {
        return Err("Unsupported CLI model options.".into());
    }
    let dir = tempfile::tempdir().map_err(|_| "Cannot prepare an isolated CLI folder.")?;
    let mut cmd = command(exe, dir.path());
    if provider == "codex" {
        std::fs::write(dir.path().join("response.json"), schema.to_string())
            .map_err(|_| "Cannot prepare the response schema.")?;
        cmd.args([
            "--ask-for-approval",
            "never",
            "exec",
            "--sandbox",
            "read-only",
            "--skip-git-repo-check",
            "--ephemeral",
            "--ignore-user-config",
            "--no-subagents",
            "--color",
            "never",
        ]);
        restrict_codex(&mut cmd);
        if let Some(effort) = options.effort {
            cmd.arg("-c")
                .arg(format!("model_reasoning_effort=\"{effort}\""));
        }
        if options.priority {
            // Codex calls its priority service tier "fast" in configuration.
            cmd.args(["-c", "service_tier=\"fast\""]);
        }
        cmd.args(["--output-schema", "response.json", "--model", model, "-"]);
    } else {
        cmd.args(CLAUDE_RESTRICTIONS)
            .args(CLAUDE_OUTPUT)
            .arg(schema.to_string())
            .args(["--model", model]);
        if let Some(effort) = options.effort {
            cmd.args(["--effort", effort]);
        }
    }
    let bytes = execute(cmd, prompt, cancel, TIMEOUT, MAX_OUTPUT)?;
    let mut reply: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    let usage = if provider == "claude" {
        super::Usage::parse(&reply["usage"], false)
    } else {
        None
    };
    if provider == "claude" {
        match reply.get("is_error").and_then(Value::as_bool) {
            Some(false) => reply = reply.get_mut("structured_output").ok_or(INVALID)?.take(),
            Some(true) => return Err(diagnostic(&bytes, &[])),
            None => return Err(INVALID.into()),
        }
    }
    if !reply.is_object() {
        return Err(INVALID.into());
    }
    Ok((reply, usage))
}

fn command(exe: &Path, dir: &Path) -> Command {
    let mut cmd = Command::new(exe);
    // Keep normal CLI sign-in locations. Do not copy the host's API keys,
    // endpoint overrides, debug logging settings or runtime injection flags.
    cmd.current_dir(dir).env_clear();
    for key in [
        "PATH",
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "LANG",
        "LC_ALL",
    ] {
        if let Some(value) = env::var_os(key) {
            cmd.env(key, value);
        }
    }
    cmd.env("NO_COLOR", "1")
        .env("DISABLE_AUTOUPDATER", "1")
        .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    }
    cmd
}

fn diagnostic(out: &[u8], err: &[u8]) -> String {
    let contains = |keys: &[&str]| {
        [out, err].iter().any(|bytes| {
            let text = String::from_utf8_lossy(bytes).to_lowercase();
            keys.iter().any(|key| text.contains(key))
        })
    };
    if contains(&[
        "quota",
        "insufficient_credit",
        "credit balance",
        "rate limit",
        "rate_limit",
        "429",
    ]) {
        "The provider reached a quota or rate limit. Check usage before retrying."
    } else if contains(&[
        "401",
        "sign in",
        "unauthorized",
        "login",
        "log in",
        "logged in",
        "authenti",
        "api key",
        "api_key",
    ]) {
        "Sign in to the selected CLI locally, then review and retry."
    } else if contains(&[
        "unknown option",
        "unexpected argument",
        "unknown feature",
        "unrecognized",
    ]) {
        RESTRICTED
    } else {
        "The CLI failed. Check account access, model availability and the connection."
    }
    .into()
}

fn read_pipe(
    stream: impl Read + Send + 'static,
    overflow: Arc<AtomicBool>,
    limit: u64,
) -> thread::JoinHandle<std::io::Result<Vec<u8>>> {
    thread::spawn(move || {
        let mut bytes = vec![];
        stream.take(limit + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > limit {
            overflow.store(true, Ordering::Release);
        }
        Ok(bytes)
    })
}

fn execute(
    cmd: Command,
    prompt: &str,
    cancel: &AtomicBool,
    timeout: Duration,
    limit: u64,
) -> Result<Vec<u8>, String> {
    let output = capture(cmd, prompt, cancel, timeout, limit)?;
    if !output.status.success() {
        return Err(diagnostic(&output.stdout, &output.stderr));
    }
    Ok(output.stdout)
}

fn capture(
    mut cmd: Command,
    prompt: &str,
    cancel: &AtomicBool,
    timeout: Duration,
    limit: u64,
) -> Result<std::process::Output, String> {
    if cancel.load(Ordering::Acquire) {
        return Err(CANCELLED.into());
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| UNAVAILABLE)?;
    #[cfg(windows)]
    let _job = own_process_tree(&child, false).map_err(|_| {
        let _ = child.kill();
        let _ = child.wait();
        "Unable to isolate the CLI process. No research text was sent."
    })?;
    // Process creation can take time on Windows. Do not send the prompt if
    // the researcher stopped that attempt while its executable was starting.
    if cancel.load(Ordering::Acquire) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(CANCELLED.into());
    }
    // Writing and both drains run concurrently. Even a provider that never
    // consumes stdin or leaves a pipe open must still be cancellable.
    let start = Instant::now();
    let overflow = Arc::new(AtomicBool::new(false));
    let stdout = read_pipe(child.stdout.take().unwrap(), overflow.clone(), limit);
    let stderr = read_pipe(
        child.stderr.take().unwrap(),
        overflow.clone(),
        limit.min(MAX_OUTPUT),
    );
    let mut stdin = child.stdin.take().unwrap();
    let text = prompt.as_bytes().to_owned();
    let input = thread::spawn(move || stdin.write_all(&text));
    let reason = loop {
        if cancel.load(Ordering::Acquire) {
            break CANCELLED;
        }
        if start.elapsed() >= timeout {
            break "The CLI timed out. Check provider activity before retrying.";
        }
        let status = match child.try_wait() {
            Ok(value) => value,
            Err(_) => break "Lost contact with the CLI. Check provider activity before retrying.",
        };
        let finished = stdout.is_finished() && stderr.is_finished() && input.is_finished();
        if overflow.load(Ordering::Acquire) {
            break "The CLI exceeded the response size limit.";
        }
        if let Some(status) = status.filter(|_| finished) {
            let out = stdout.join().ok().and_then(Result::ok).ok_or(INVALID)?;
            let err = stderr.join().ok().and_then(Result::ok).ok_or(INVALID)?;
            if status.success() && !matches!(input.join(), Ok(Ok(()))) {
                return Err("The CLI could not receive the complete request.".into());
            }
            return Ok(std::process::Output {
                status,
                stdout: out,
                stderr: err,
            });
        }
        thread::sleep(Duration::from_millis(20));
    };
    let _ = child.kill();
    let _ = child.wait();
    Err(reason.into())
}

// Keep the job handle only in the desktop app. Windows closes it on abrupt app
// exit too, so CLI children cannot continue unattended after a restart.
#[cfg(windows)]
fn own_process_tree(
    child: &impl std::os::windows::io::AsRawHandle,
    interactive: bool,
) -> Result<std::os::windows::io::OwnedHandle, ()> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::System::JobObjects::*;
    // SAFETY: null arguments request a new, unnamed, non-inheritable job.
    // The returned handle is immediately owned. Both handles and the fully
    // initialized limit structure stay live throughout the Win32 calls.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() {
            return Err(());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if interactive {
            // A browser opened by the login CLI belongs to the user.
            info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
        }
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&info).cast(),
            std::mem::size_of_val(&info) as u32,
        ) == 0
            || AssignProcessToJobObject(raw, child.as_raw_handle()) == 0
        {
            return Err(());
        }
        Ok(job)
    }
}
