//! Read the same initialization metadata as T3 Code's ClaudeProvider.ts.
//! Talk to the native CLI over the SDK's stream protocol, without a user turn.
use super::{capture, command, CLAUDE_RESTRICTIONS};
use serde_json::Value;
use std::{path::Path, sync::atomic::AtomicBool, time::Duration};

const INITIALIZE: &str = concat!(
    r#"{"type":"control_request","request_id":"r3lemma-models","request":{"subtype":"initialize"}}"#,
    "\n"
);

pub(super) fn probe(exe: &Path) -> Option<Vec<Value>> {
    let dir = tempfile::tempdir().ok()?;
    let mut cmd = command(exe, dir.path());
    cmd.args(CLAUDE_RESTRICTIONS).args([
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
    ]);
    // Close stdin immediately after initialize. Never send a user message.
    let output = capture(
        cmd,
        INITIALIZE,
        &AtomicBool::new(false),
        Duration::from_secs(8),
        1024 * 1024,
    )
    .ok()?;
    if !output.status.success() {
        return None;
    }
    models(&output.stdout)
}

fn models(stdout: &[u8]) -> Option<Vec<Value>> {
    // The stream also contains events unrelated to this request. The matching
    // envelope can include account details. Only pass models to the catalog.
    for line in stdout.split(|&byte| byte == b'\n') {
        let Ok(mut event) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if event["type"] != "control_response"
            || event["response"]["request_id"] != "r3lemma-models"
        {
            continue;
        }
        let response = &mut event["response"];
        if response["subtype"] != "success" {
            return None;
        }
        return match response.get_mut("response")?.get_mut("models")?.take() {
            Value::Array(rows) => Some(rows),
            _ => None,
        };
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn response() -> Value {
        json!({
            "type": "control_response",
            "response": {
                "request_id": "r3lemma-models",
                "subtype": "success",
                "response": {
                    "account": {"email": "private@example.test"},
                    "models": [{"value": "opus", "resolvedModel": "claude-opus-5-5"}]
                }
            }
        })
    }

    #[test]
    fn initialize_is_the_only_request_and_only_its_models_are_returned() {
        let request: Value = serde_json::from_str(INITIALIZE).unwrap();
        assert_eq!(
            request,
            json!({
                "type": "control_request",
                "request_id": "r3lemma-models",
                "request": {"subtype": "initialize"}
            })
        );
        let event = json!({"type": "system", "subtype": "ui_invalidate"});
        let mut unrelated = response();
        unrelated["response"]["request_id"] = json!("other");
        unrelated["response"]["response"]["models"] = json!([]);
        let stream = format!("{event}\r\n{unrelated}\n{}\r\n", response());
        assert_eq!(
            models(stream.as_bytes()).unwrap(),
            vec![json!({"value": "opus", "resolvedModel": "claude-opus-5-5"})]
        );
    }

    #[test]
    fn missing_invalid_and_failed_initialization_fall_back_to_the_catalog() {
        assert!(models(b"private diagnostic").is_none());
        for (path, value) in [
            ("/type", json!("result")),
            ("/response/subtype", json!("error")),
            ("/response/response/models", json!({})),
            ("/response/response", Value::Null),
        ] {
            let mut malformed = response();
            *malformed.pointer_mut(path).unwrap() = value;
            assert!(models(malformed.to_string().as_bytes()).is_none());
        }
    }
}
