//! Standalone test executable. Compile once with rustc and copy to both CLI names
//! in a temporary PATH directory. It has no provider dependencies or network I/O.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::env;
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, Read, Write};
use std::path::Path;
use std::process;
use std::time::Duration;

fn codex_models(bin: &Path) {
    let mut initialized = false;
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        if line.contains(r#""method":"initialize""#) {
            assert!(line.contains(r#""id":0"#));
            println!(r#"{{"id":0,"result":{{"userAgent":"test"}}}}"#);
            io::stdout().flush().unwrap();
            initialized = true;
        } else if line.contains(r#""method":"initialized""#) {
            assert!(initialized);
        } else {
            assert!(initialized && line.contains(r#""method":"model/list""#));
            assert!(line.contains(r#""id":1"#));
            fs::write(bin.join("codex-initialized"), "").unwrap();
            let response = r#"{"id":1,"result":{"data":[
                {"id":"ui-extra-codex","model":"ui-extra-codex","displayName":"Codex Extra",
                 "supportedReasoningEfforts":[{"reasoningEffort":"high"}],"hidden":false}
            ],"nextCursor":null}}"#;
            println!("{}", response.replace(['\n', '\r'], ""));
            return;
        }
    }
}

fn claude_models(bin: &Path) {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    // The control handshake is the entire input. No user messages or prompts.
    assert_eq!(input.lines().count(), 1);
    for field in [
        r#""type":"control_request""#,
        r#""request_id":"r3lemma-models""#,
        r#""subtype":"initialize""#,
    ] {
        assert!(input.contains(field));
    }
    assert!(!input.contains("\"user\"") && !input.contains("\"prompt\""));
    fs::write(bin.join("claude-initialized"), "").unwrap();
    if bin.join("bad-claude-probe").exists() {
        return println!("private diagnostic");
    }
    let response = r#"{"type":"control_response","response":{"subtype":"success","request_id":"r3lemma-models","response":{
        "account":{"email":"private@example.test"},"models":[
        {"value":"default","displayName":"Default route"},
        {"value":"sonnet","displayName":"Sonnet alias","resolvedModel":"claude-sonnet-5-5"},
        {"value":"sonnet-route","displayName":"Duplicate route","resolvedModel":"claude-sonnet-5-5[1m]"},
        {"value":"ui-claude-reported","displayName":"Research Extra","supportsEffort":true,
         "supportedEffortLevels":["low","high"],"description":"private diagnostic"},
        {"value":"ui-claude-reported","displayName":"Duplicate extra"},
        {"value":"--invalid","displayName":"Invalid slug"}
    ]}}}"#;
    println!(r#"{{"type":"system","subtype":"ui_invalidate"}}"#);
    println!("{}", response.replace(['\n', '\r'], ""));
}

fn main() {
    let exe = env::current_exe().unwrap();
    let bin = exe.parent().unwrap();
    let args: Vec<_> = env::args().skip(1).collect();
    let claude = exe.file_stem().unwrap() == "claude";
    if !claude && args[0] == "app-server" {
        assert_eq!(
            env::var("CODEX_INTERNAL_ORIGINATOR_OVERRIDE").unwrap(),
            "r3lemma"
        );
        assert_eq!(&args[1..3], ["--listen", "stdio://"]);
        return codex_models(bin);
    }
    if matches!(args[0].as_str(), "auth" | "login" | "logout") {
        assert!(env::var_os("OPENAI_API_KEY").is_none());
        assert!(env::var_os("ANTHROPIC_API_KEY").is_none());
        assert!(env::var_os("CLAUDE_CODE_OAUTH_TOKEN").is_none());
        assert!(env::var_os("NO_COLOR").is_some());
        assert_ne!(env::current_dir().unwrap(), bin);
        let provider = if claude { "claude" } else { "codex" };
        let signed_in = bin.join(format!("{provider}.signed-in"));
        let args: Vec<_> = args.iter().map(String::as_str).collect();
        match (claude, args.as_slice()) {
            (false, ["login"]) | (true, ["auth", "login"]) => {
                if bin.join("slow-login").exists() {
                    fs::write(bin.join(format!("{provider}.login-started")), "").unwrap();
                    std::thread::sleep(Duration::from_secs(30));
                }
                fs::write(signed_in, "").unwrap();
            }
            (false, ["logout"]) | (true, ["auth", "logout"]) => {
                if signed_in.exists() {
                    fs::remove_file(signed_in).unwrap();
                }
            }
            (false, ["login", "status"]) | (true, ["auth", "status", "--json"]) => {
                if bin.join("bad-status").exists() {
                    return println!("private diagnostic");
                }
                let active = signed_in.exists();
                if claude {
                    println!(r#"{{"loggedIn":{active},"email":"private@example.test"}}"#);
                } else if active {
                    eprintln!("Logged in using ChatGPT");
                } else {
                    eprintln!("Not logged in");
                }
                if !active {
                    process::exit(1);
                }
            }
            _ => panic!("unexpected account command"),
        }
        return;
    }
    if args.iter().any(|arg| arg == "--help")
        || matches!(args[0].as_str(), "debug" | "features" | "--version")
    {
        assert_eq!(env::var_os("USERPROFILE"), env::var_os("CODEX_HOME"));
        assert_eq!(env::var_os("HOME"), env::var_os("CLAUDE_CONFIG_DIR"));
        assert!(env::var_os("CODEX_HOME").is_some());
        assert!(env::var_os("OPENAI_API_KEY").is_none());
        assert!(env::var_os("ANTHROPIC_API_KEY").is_none());
    }
    if !claude && args == ["--version"] {
        return println!("codex-cli 0.177.3");
    }
    if claude && args == ["--version"] {
        return if bin.join("bad-claude-version").exists() {
            println!("private diagnostic");
        } else {
            println!("2.1.351 (Claude Code)");
        };
    }
    if args.iter().any(|arg| arg == "--help") {
        if bin.join("unsupported").exists() {
            println!("--model");
        } else if claude {
            println!("--print --tools --disallowedTools --safe-mode --restricted --strict-mcp-config --permission-mode --no-chrome --disable-slash-commands --no-session-persistence --input-format --output-format --json-schema --verbose");
            println!("  --effort <level>    Effort for this session\n                      (low, medium, high, xhigh, max)");
            println!("  --model <model>     Use an alias e.g.\n                      'opus' or 'sonnet' or a full ID.");
            println!("  --other             'haiku'");
        } else if args == ["debug", "models", "--help"] {
            if !bin.join("no-bundled").exists() {
                println!("  --bundled    Use the offline catalog");
            }
        } else {
            assert_eq!(args[0], "exec");
            println!("--config --disable --model --sandbox --skip-git-repo-check --ephemeral --ignore-user-config --no-subagents --output-schema");
        }
        return;
    }
    if args[0] == "debug" {
        assert_eq!(args, ["debug", "models", "--bundled"]);
        fs::write(bin.join("catalog-read"), "").unwrap();
        if bin.join("bad-catalog").exists() {
            return println!("private diagnostic");
        }
        if bin.join("large-catalog").exists() {
            // Offline catalogs can exceed the normal reply limit.
            print!("{}", " ".repeat(1_100_000));
        }
        let metadata = r#"{"models":[
          {"slug":"ui-codex-worker","display_name":"Research Worker","visibility":"list",
           "supported_reasoning_levels":[{"effort":"low"},{"effort":"high"},{"effort":"ultra"},{"effort":"persistent"}],
           "service_tiers":[{"id":"priority"}]},
          {"slug":"ui-codex-planner","display_name":"Research Planner","visibility":"list",
           "supported_reasoning_levels":[{"effort":"low"}]},
          {"slug":"private","visibility":"hide"},
          {"slug":"--flag","visibility":"list"}
        ]}"#;
        if bin.join("pair-small-window").exists() {
            println!("{}", metadata.replacen(
                r#""models":["#,
                r#""models":[{"slug":"ui-pair-capacity","display_name":"Limited","visibility":"list","context_window":5000},"#,
                1,
            ));
        } else {
            println!("{metadata}");
        }
        return;
    }
    if args == ["features", "list"] {
        for feature in [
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
        ] {
            println!("{feature} stable true");
        }
        return;
    }
    let value = |flag: &str| &args[args.iter().position(|v| v == flag).unwrap() + 1];
    if claude {
        for flag in [
            "--restricted",
            "--safe-mode",
            "--strict-mcp-config",
            "--no-session-persistence",
        ] {
            assert!(args.iter().any(|arg| arg == flag));
        }
        assert_eq!(value("--tools"), "");
        assert_eq!(value("--permission-mode"), "dontAsk");
        if args.iter().any(|v| v == "--input-format") {
            assert_eq!(value("--input-format"), "stream-json");
            assert_eq!(value("--output-format"), "stream-json");
            assert!(!args.iter().any(|v| v == "--model"));
            return claude_models(bin);
        }
        assert!(value("--json-schema").starts_with('{'));
    } else {
        assert_eq!(value("--sandbox"), "read-only");
        assert_eq!(value("--ask-for-approval"), "never");
        assert!(args.iter().any(|arg| arg == "--ignore-user-config"));
        assert!(args.iter().any(|arg| arg == "--ephemeral"));
        assert!(args.windows(2).any(|p| p == ["--disable", "shell_tool"]));
        assert!(fs::read_to_string(value("--output-schema"))
            .unwrap()
            .starts_with('{'));
    }
    let model = value("--model");
    let mut prompt = String::new();
    io::stdin().read_to_string(&mut prompt).unwrap();
    assert!(!prompt.is_empty());
    assert!(!args.iter().any(|arg| arg.contains(&prompt)));
    let mut calls = OpenOptions::new()
        .create(true)
        .append(true)
        .open(bin.join("calls.log"))
        .unwrap();
    writeln!(calls, "{model}").unwrap();
    if model.starts_with("ui-")
        || matches!(
            model.as_str(),
            "sonnet" | "opus" | "claude-sonnet-5-5" | "claude-sonnet-4-6@20260217"
        )
    {
        fs::write(bin.join(format!("{model}.txt")), prompt).unwrap();
        let cfg = |key: &str| {
            args.windows(2)
                .filter(|pair| pair[0] == "-c")
                .find_map(|pair| pair[1].strip_prefix(key))
        };
        let effort = if claude {
            args.windows(2)
                .find(|pair| pair[0] == "--effort")
                .map(|pair| format!("\"{}\"", pair[1]))
        } else {
            cfg("model_reasoning_effort=").map(str::to_owned)
        }
        .unwrap_or_else(|| "null".into());
        let priority = match cfg("service_tier=") {
            None => false,
            Some("\"fast\"") if !claude => true,
            _ => panic!("unexpected tier"),
        };
        fs::write(
            bin.join(format!("{model}.options.json")),
            format!(r#"{{"effort":{effort},"priority":{priority}}}"#),
        )
        .unwrap();
    }
    match model.as_str() {
        "ui-presentation" | "ui-usage-partial" => {
            let release = if model == "ui-usage-partial" {
                "usage-released"
            } else {
                "presentation-release"
            };
            for _ in 0..400 {
                if bin.join(release).exists() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        "ui-slow" | "stalled" => std::thread::sleep(Duration::from_secs(30)),
        "malformed" => return println!("private diagnostic"),
        "quota" => {
            eprintln!("quota exceeded: private diagnostic");
            process::exit(1)
        }
        "auth" => return println!(r#"{{"is_error":true,"result":"401 private diagnostic"}}"#),
        "oversized" => return println!("{}", "z".repeat(1_100_000)),
        _ => {}
    }
    let response = fs::read_to_string(bin.join(format!("{model}.json"))).unwrap();
    if claude && model == "ui-pair-b" {
        println!(
            r#"{{"is_error":false,"usage":{{"input_tokens":231,"output_tokens":46}},"structured_output":{response}}}"#
        );
    } else if claude && model == "ui-usage-partial" {
        println!(
            r#"{{"is_error":false,"usage":{{"input_tokens":0,"cache_read_input_tokens":0}},"structured_output":{response}}}"#
        );
    } else if claude {
        println!(r#"{{"is_error":false,"structured_output":{response}}}"#);
    } else {
        println!("{response}");
    }
}
