use super::*;
use serde_json::json;
use std::fs;

fn fixtures(bin: &Path) -> (PathBuf, PathBuf) {
    let codex = bin.join(format!("codex{}", env::consts::EXE_SUFFIX));
    let claude = bin.join(format!("claude{}", env::consts::EXE_SUFFIX));
    // Use fixed executable paths so tests never probe accounts, mock the
    // global environment or launch an installed CLI, even on a developer PC.
    let built = Command::new("rustc")
        .args(["--edition", "2021", "src/providers/cli/fixture.rs", "-o"])
        .arg(&codex)
        .status()
        .unwrap();
    assert!(built.success());
    fs::copy(&codex, &claude).unwrap();
    (codex, claude)
}

#[test]
fn accounts_use_only_the_selected_cli_and_return_only_status() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path();
    let (codex, claude) = fixtures(bin);
    for (provider, action) in [("local", "login"), ("codex", "login --help")] {
        assert!(auth::account_with(provider, action, |_| panic!("unexpected lookup")).is_err());
    }
    assert!(auth::account_with("codex", "status", |_| None).is_err());
    for (provider, exe) in [("codex", &codex), ("claude", &claude)] {
        let account = |action| auth::account_with(provider, action, |_| Some(exe.clone()));
        assert_eq!(account("status").unwrap(), "signedOut");
        assert_eq!(account("login").unwrap(), "signedIn");
        assert!(bin.join(format!("{provider}.signed-in")).exists());
        assert_eq!(account("status").unwrap(), "signedIn");
        fs::write(bin.join("bad-status"), "").unwrap();
        assert_eq!(account("status").unwrap(), "unknown");
        fs::remove_file(bin.join("bad-status")).unwrap();
        assert_eq!(account("logout").unwrap(), "signedOut");
        assert!(!bin.join(format!("{provider}.signed-in")).exists());
    }
    fs::write(bin.join("slow-login"), "").unwrap();
    thread::scope(|scope| {
        let login = scope.spawn(|| auth::account_with("codex", "login", |_| Some(codex)));
        let start = Instant::now();
        while !bin.join("codex.login-started").exists() {
            assert!(!login.is_finished() && start.elapsed() < Duration::from_secs(5));
            thread::sleep(Duration::from_millis(20));
        }
        assert!(auth::account_with("claude", "logout", |_| panic!("overlap")).is_err());
        assert!(auth::account_with("claude", "cancel", |_| panic!("wrong provider")).is_err());
        assert_eq!(
            auth::account_with("codex", "cancel", |_| panic!("unexpected lookup")).unwrap(),
            "unknown"
        );
        assert_eq!(login.join().unwrap().unwrap_err(), "Sign-in canceled.");
    });
    assert!(!bin.join("codex.signed-in").exists());
    assert!(!bin.join("calls.log").exists());
}

#[test]
fn offline_catalogs_filter_unsafe_modes_and_unavailable_metadata() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path();
    let (codex, claude) = fixtures(bin);
    fs::write(bin.join("no-bundled"), "").unwrap();
    let codex_list = || catalog::discover(&codex, "codex", "", false).0;
    assert!(codex_list().is_empty());
    assert!(!bin.join("catalog-read").exists());
    fs::remove_file(bin.join("no-bundled")).unwrap();
    fs::write(bin.join("bad-catalog"), "").unwrap();
    assert!(codex_list().is_empty());
    fs::remove_file(bin.join("bad-catalog")).unwrap();
    fs::write(bin.join("large-catalog"), "").unwrap();
    let models = codex_list();
    assert_eq!(models.len(), 2);
    assert_eq!(models[0].info.name, "Research Worker");
    assert_eq!(models[0].info.efforts, ["low", "high"]);
    assert!(models[0].info.priority);
    assert_eq!(models[1].info.id, "ui-codex-planner");
    assert_eq!(models[1].info.efforts, ["low"]);
    assert!(!models[1].info.priority);
    let help = check(&claude, "claude").unwrap();
    let (builtins, note) = catalog::discover(&claude, "claude", &help, false);
    assert!(note.contains("2.1.351"));
    assert_eq!(
        builtins
            .iter()
            .filter(|m| !m.info.legacy)
            .map(|m| m.info.id.as_str())
            .collect::<Vec<_>>(),
        [
            "claude-opus-5-5",
            "claude-sonnet-5-5",
            "claude-fable-5-2",
            "claude-haiku-5-5"
        ]
    );
    assert!(builtins[1].info.matches("sonnet"));
    assert_eq!(
        builtins[1].info.efforts,
        ["low", "medium", "high", "xhigh", "max"]
    );
    assert!(!bin.join("claude-initialized").exists());
    assert!(!bin.join("codex-initialized").exists());
    let (live, _) = catalog::discover(&claude, "claude", &help, true);
    assert_eq!(live.len(), builtins.len() + 1);
    let reported = live.iter().find(|m| m.source == "reported").unwrap();
    assert_eq!(reported.info.id, "ui-claude-reported");
    assert_eq!(reported.info.efforts, ["low", "high"]);
    let (live, _) = catalog::discover(&codex, "codex", "", true);
    assert_eq!(live[0].info.id, "ui-extra-codex");
    assert_eq!(live.len(), 3);
    fs::write(bin.join("bad-claude-version"), "").unwrap();
    let (fallback, note) = catalog::discover(&claude, "claude", &help, false);
    assert!(note.contains("Could not read"));
    assert!(!note.contains("private diagnostic"));
    assert!(!fallback.is_empty());
    assert!(fallback.iter().all(|m| m.info.legacy));
    assert!(!bin.join("calls.log").exists());
}

#[test]
fn options_go_to_the_selected_cli_without_changing_the_prompt() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path();
    let (codex, claude) = fixtures(bin);
    let active = AtomicBool::new(false);
    let schema = json!({"type":"object"});
    let prompt = "Approved text";
    let reply = json!({"summary":"Only the supplied material."});
    for (provider, exe, model, effort, priority) in [
        ("codex", &codex, "ui-codex-worker", Some("high"), true),
        ("codex", &codex, "ui-codex-planner", None, false),
        ("claude", &claude, "sonnet", Some("medium"), false),
        (
            "claude",
            &claude,
            "claude-sonnet-4-6@20260217",
            Some("high"),
            false,
        ),
        ("claude", &claude, "opus", None, false),
    ] {
        fs::write(bin.join(format!("{model}.json")), reply.to_string()).unwrap();
        let options = Options { effort, priority };
        assert_eq!(
            send(exe, provider, model, options, prompt, &schema, &active)
                .unwrap()
                .0,
            reply
        );
        assert_eq!(
            fs::read_to_string(bin.join(format!("{model}.txt"))).unwrap(),
            prompt
        );
        let raw = fs::read(bin.join(format!("{model}.options.json"))).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&raw).unwrap(),
            json!({"effort":effort,"priority":priority})
        );
    }
    for invalid in [
        Options {
            effort: Some("high\nother=1"),
            priority: false,
        },
        Options {
            effort: None,
            priority: true,
        },
    ] {
        assert!(send(&claude, "claude", "opus", invalid, prompt, &schema, &active).is_err());
    }
    assert_eq!(
        fs::read_to_string(bin.join("calls.log"))
            .unwrap()
            .lines()
            .count(),
        5
    );
}

#[test]
fn cli_doubles_check_capabilities_scope_failures_and_cancellation() {
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path();
    let (codex, claude) = fixtures(bin);
    let prompt = "Use exactly this text.\nLiterature — Δ = 2 & $HOME \"quoted\".";
    let schema = json!({"type":"object"});
    let reply = json!({"summary":"Only the supplied material."});
    let active = AtomicBool::new(false);
    let call = |exe: &Path, provider: &str, model: &str, cancel: &AtomicBool| {
        send(
            exe,
            provider,
            model,
            Options::default(),
            prompt,
            &schema,
            cancel,
        )
    };
    for (provider, exe) in [("codex", &codex), ("claude", &claude)] {
        fs::write(bin.join("unsupported"), "").unwrap();
        assert_eq!(check(exe, provider).unwrap_err(), RESTRICTED);
        fs::remove_file(bin.join("unsupported")).unwrap();
        check(exe, provider).unwrap();
        let model = format!("ui-{provider}");
        fs::write(bin.join(format!("{model}.json")), reply.to_string()).unwrap();
        assert_eq!(call(exe, provider, &model, &active).unwrap().0, reply);
        assert_eq!(
            fs::read_to_string(bin.join(format!("{model}.txt"))).unwrap(),
            prompt
        );
    }
    for (provider, exe, model, expected) in [
        ("codex", &codex, "quota", "quota"),
        ("claude", &claude, "auth", "Sign in"),
        ("claude", &claude, "malformed", "valid structured"),
        ("codex", &codex, "oversized", "size limit"),
    ] {
        let reason = call(exe, provider, model, &active).unwrap_err();
        assert!(reason.contains(expected), "{reason}");
        assert!(!reason.contains("private diagnostic"));
    }
    let cancel = AtomicBool::new(true);
    assert_eq!(
        call(&claude, "claude", "ui-slow", &cancel).unwrap_err(),
        CANCELLED
    );
    cancel.store(false, Ordering::Release);
    thread::scope(|s| {
        let call = s.spawn(|| call(&claude, "claude", "ui-slow", &cancel));
        let start = Instant::now();
        while !bin.join("ui-slow.txt").is_file() {
            assert!(start.elapsed() < Duration::from_secs(8));
            thread::sleep(Duration::from_millis(10));
        }
        cancel.store(true, Ordering::Release);
        assert_eq!(call.join().unwrap().unwrap_err(), CANCELLED);
        assert!(start.elapsed() < Duration::from_secs(10));
    });
    let mut cmd = command(&claude, dir.path());
    cmd.args(CLAUDE_RESTRICTIONS)
        .args(CLAUDE_OUTPUT)
        .args(["{}", "--model", "stalled"]);
    assert!(
        execute(cmd, prompt, &active, Duration::from_secs(2), MAX_OUTPUT)
            .unwrap_err()
            .contains("timed out")
    );
    assert_eq!(
        fs::read_to_string(bin.join("calls.log"))
            .unwrap()
            .lines()
            .collect::<Vec<_>>(),
        [
            "ui-codex",
            "ui-claude",
            "quota",
            "auth",
            "malformed",
            "oversized",
            "ui-slow",
            "stalled"
        ]
    );
}
