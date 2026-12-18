//! Stdio adaptation of T3 Code v0.1.16 CodexProvider.requestAllCodexModels.
//! Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
use super::{command, restrict_codex};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::Stdio;
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime};

const CLIENT: &str = "r3lemma";
const TIMEOUT: Duration = Duration::from_secs(8);

// Quota and model discovery are separate, explicitly selected metadata operations.
// No listener on a network port, conversation, project path or prompt.
pub(super) fn probe(exe: &Path, quota: bool) -> Option<Vec<Value>> {
    let dir = tempfile::tempdir().ok()?;
    let mut cmd = command(exe, dir.path());
    // Codex can start refreshing before it sees the initialize request.
    cmd.env("CODEX_INTERNAL_ORIGINATOR_OVERRIDE", CLIENT).args([
        "app-server",
        "--listen",
        "stdio://",
    ]);
    restrict_codex(&mut cmd);
    let started = SystemTime::now();
    let deadline = Instant::now() + TIMEOUT;
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let result = (|| {
        #[cfg(windows)]
        let _job = super::own_process_tree(&child, false).ok()?;
        let stdin = child.stdin.take()?;
        let stdout = child.stdout.take()?;
        let (send, receive) = mpsc::channel();
        std::thread::Builder::new()
            .spawn(move || {
                let _ = exchange(stdin, stdout, started, deadline, send, quota);
            })
            .ok()?;
        // Keep the first complete result even if the second exchange hangs.
        latest(receive, deadline)
    })();
    // Bound the entire exchange, including blocked reads or writes and all
    // pages. The app-server may stay alive after the last result.
    let _ = child.kill();
    let _ = child.wait();
    result
}

fn latest(receive: mpsc::Receiver<Vec<Value>>, deadline: Instant) -> Option<Vec<Value>> {
    let mut result = None;
    while let Ok(rows) = receive.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        result = Some(rows);
    }
    result
}

// Only inspect the modification time of the local CLI's model cache.
// Reject relative paths, device namespaces and network shares.
fn local_home(path: &Path) -> bool {
    if !path.is_absolute() || path.to_string_lossy().starts_with("//") {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        if !matches!(path.components().next(), Some(Component::Prefix(p))
            if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        {
            return false;
        }
    }
    true
}

fn refreshed(home: &Path, started: SystemTime, deadline: Instant) -> bool {
    if !local_home(home) {
        return false;
    }
    let cache = home.join("models_cache.json");
    let until = deadline.min(Instant::now() + Duration::from_secs(2));
    loop {
        // Signed-out installations typically have no cache at all.
        let Ok(metadata) = cache.symlink_metadata() else {
            return false;
        };
        if !metadata.is_file() {
            return false;
        }
        let Ok(modified) = metadata.modified() else {
            return false;
        };
        if modified >= started {
            return true;
        }
        let remaining = until.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return false;
        }
        std::thread::sleep(remaining.min(Duration::from_millis(100)));
    }
}

fn exchange(
    mut input: impl Write,
    output: impl Read,
    started: SystemTime,
    deadline: Instant,
    send: mpsc::Sender<Vec<Value>>,
    quota: bool,
) -> Option<()> {
    let mut lines = BufReader::new(output.take(4 * 1024 * 1024)).lines();
    let mut response = |id: u32| -> Option<Value> {
        for line in lines.by_ref() {
            let mut event = serde_json::from_str::<Value>(&line.ok()?).ok()?;
            if event["id"] == id && event.get("method").is_none() {
                return event
                    .get_mut("result")
                    .filter(|r| r.is_object())
                    .map(Value::take);
            }
        }
        None
    };
    let init = json!({"method":"initialize","id":0,"params":{
        "clientInfo":{"name":CLIENT,"title":CLIENT,"version":env!("CARGO_PKG_VERSION")},
        "capabilities":{"experimentalApi":true}
    }});
    writeln!(input, "{init}").ok()?;
    input.flush().ok()?;
    let initialized = response(0)?;
    writeln!(input, "{}", json!({"method":"initialized"})).ok()?;
    if quota {
        let request = json!({"method":"account/rateLimits/read","id":1,"params":{}});
        writeln!(input, "{request}").ok()?;
        input.flush().ok()?;
        return send.send(vec![response(1)?]).ok();
    }
    let mut id = 0;
    send.send(request_models(&mut input, &mut response, &mut id)?)
        .ok()?;
    // Like T3 Code, read again if app-server refreshed its shared catalog
    // since launch. Never request account information just to decide this.
    if let Some(home) = initialized["codexHome"].as_str() {
        if refreshed(Path::new(home), started, deadline) && Instant::now() < deadline {
            send.send(request_models(&mut input, &mut response, &mut id)?)
                .ok()?;
        }
    }
    Some(())
}

fn request_models(
    input: &mut impl Write,
    response: &mut impl FnMut(u32) -> Option<Value>,
    last_id: &mut u32,
) -> Option<Vec<Value>> {
    let mut params = json!({});
    let mut models = Vec::new();
    for _ in 0..16 {
        *last_id += 1;
        let id = *last_id;
        let request = json!({"method":"model/list","id":id,"params":params});
        writeln!(input, "{request}").ok()?;
        input.flush().ok()?;
        let mut page = response(id)?;
        models.append(page.get_mut("data")?.as_array_mut()?);
        if models.len() > 1024 {
            return None;
        }
        match &page["nextCursor"] {
            Value::Null => return Some(models),
            Value::String(s) if s.is_empty() => return Some(models),
            Value::String(s) if s.len() <= 4096 && params["cursor"] != *s => {
                params = json!({"cursor":s})
            }
            _ => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(input: impl Write, output: &[u8]) -> Option<Vec<Value>> {
        let (send, receive) = mpsc::channel();
        let deadline = Instant::now() + TIMEOUT;
        let _ = exchange(input, output, SystemTime::UNIX_EPOCH, deadline, send, false);
        latest(receive, deadline)
    }

    #[test]
    fn explicit_limit_refresh_only_reads_metadata() {
        let stream = concat!(
            r#"{"id":0,"result":{}}"#,
            "\n",
            r#"{"id":1,"result":{"rateLimits":{"primary":{"usedPercent":17}}}}"#,
            "\n"
        );
        let (send, receive) = mpsc::channel();
        let mut sent = vec![];
        let deadline = Instant::now() + TIMEOUT;
        exchange(
            &mut sent,
            stream.as_bytes(),
            SystemTime::UNIX_EPOCH,
            deadline,
            send,
            true,
        )
        .unwrap();
        let result = latest(receive, deadline).unwrap();
        assert_eq!(result[0]["rateLimits"]["primary"]["usedPercent"], 17);
        let methods: Vec<_> = String::from_utf8(sent)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str::<Value>(line).unwrap()["method"].clone())
            .collect();
        assert_eq!(
            methods,
            ["initialize", "initialized", "account/rateLimits/read"]
        );
    }

    #[test]
    fn follows_pages_without_starting_a_thread_or_accepting_partial_results() {
        let stream = concat!(
            "{\"id\":0,\"result\":{}}\n",
            "{\"method\":\"account/updated\"}\n",
            "{\"id\":1,\"result\":{\"data\":[1],\"nextCursor\":\"part-two\"}}\n",
            "{\"id\":2,\"result\":{\"data\":[2],\"nextCursor\":null}}\n"
        );
        let mut sent = vec![];
        assert_eq!(
            run(&mut sent, stream.as_bytes()).unwrap(),
            [json!(1), json!(2)]
        );
        let messages: Vec<Value> = String::from_utf8(sent)
            .unwrap()
            .lines()
            .map(|s| serde_json::from_str(s).unwrap())
            .collect();
        assert_eq!(
            messages
                .iter()
                .map(|m| m["method"].as_str().unwrap())
                .collect::<Vec<_>>(),
            ["initialize", "initialized", "model/list", "model/list"]
        );
        assert_eq!(messages[3]["params"]["cursor"], "part-two");
        assert!(run(
            Vec::new(),
            stream.split("{\"id\":2").next().unwrap().as_bytes()
        )
        .is_none());
    }

    #[test]
    fn rereads_changed_cache_and_keeps_first_complete_list_on_failure() {
        let home = tempfile::tempdir().unwrap();
        let init = json!({"id":0, "result":{"codexHome":home.path()}});
        let first = format!(
            "{init}\n{}\n{}\n",
            json!({"id":1,"result":{"data":[1],"nextCursor":"two"}}),
            json!({"id":2,"result":{"data":[2]}})
        );
        let second = format!(
            "{first}{}\n",
            json!({"id":3,"result":{"data":[3],"nextCursor":"next"}})
        );
        let stream = format!("{second}{}\n", json!({"id":4,"result":{"data":[4]}}));
        assert_eq!(
            run(Vec::new(), stream.as_bytes()).unwrap(),
            [json!(1), json!(2)]
        );
        std::fs::write(home.path().join("models_cache.json"), "metadata only").unwrap();
        assert_eq!(
            run(Vec::new(), second.as_bytes()).unwrap(),
            [json!(1), json!(2)]
        );
        let mut sent = vec![];
        assert_eq!(
            run(&mut sent, stream.as_bytes()).unwrap(),
            [json!(3), json!(4)]
        );
        let messages: Vec<Value> = String::from_utf8(sent)
            .unwrap()
            .lines()
            .map(|s| serde_json::from_str(s).unwrap())
            .collect();
        assert_eq!(messages[0]["params"]["clientInfo"]["name"], CLIENT);
        assert_eq!(messages[4]["params"], json!({}));
        assert_eq!(messages[5]["params"]["cursor"], "next");
    }

    #[test]
    fn timeout_retains_first_result_and_nonlocal_paths_are_ignored() {
        let (send, receive) = mpsc::channel();
        send.send(vec![json!(1)]).unwrap();
        assert_eq!(latest(receive, Instant::now()).unwrap(), [json!(1)]);
        for path in [
            "relative",
            "//server/share",
            r"\\server\share",
            r"\\?\UNC\server\share",
        ] {
            assert!(!local_home(Path::new(path)));
        }
    }
}
