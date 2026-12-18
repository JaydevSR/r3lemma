//! Text-only Chat Completions on an explicitly selected loopback port.
//! Nothing in a project or a model response can select a different host.
use reqwest::{redirect, retry, Client};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const MAX_REPLY: usize = 1_000_000;
const TIMEOUT: Duration = Duration::from_secs(600);
const STOPPED: &str = "Local model call stopped.";
const TIMED_OUT: &str = "The local model timed out. Check the server before retrying.";
const MALFORMED: &str =
    "The local model did not return a complete JSON object. Check structured output support.";
const TOO_LARGE: &str = "The local model exceeded the response size limit.";

pub(super) fn request(
    port: u16,
    model: &str,
    prompt: &str,
    schema: &Value,
    cancel: &AtomicBool,
) -> Result<super::Report, String> {
    if port == 0 || model.trim().is_empty() {
        return Err("Choose a local port and model ID.".into());
    }
    let body = json!({
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": false,
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "reply", "strict": true, "schema": schema}
        }
    });
    // Called on the provider thread. Poll the same future until it completes
    // or Stop drops the exchange, including a stalled connect or body read.
    tauri::async_runtime::block_on(async {
        let mut call = std::pin::pin!(post(port, body, TIMEOUT));
        while !cancel.load(Ordering::Acquire) {
            if let Ok(result) = tokio::time::timeout(Duration::from_millis(50), &mut call).await {
                return if cancel.load(Ordering::Acquire) {
                    Err(STOPPED.into())
                } else {
                    result
                };
            }
        }
        Err(STOPPED.into())
    })
}

fn transport_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        TIMED_OUT
    } else {
        "Could not reach the local model. Check that the server is running on the selected port."
    }
    .into()
}

fn client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .no_proxy()
        .redirect(redirect::Policy::none())
        .retry(retry::never())
        .timeout(timeout)
        .build()
        .map_err(transport_error)
}

async fn receive(mut response: reqwest::Response, malformed: &str) -> Result<Value, String> {
    // Error bodies and headers may contain credentials, paths or prompt text.
    match response.status().as_u16() {
        200 => {}
        300..=399 => return Err("Local model redirects are disabled. Check the port.".into()),
        401 | 403 => {
            return Err("Choose a local server that accepts requests without credentials.".into())
        }
        402 | 429 => return Err("Check the local server's quota before retrying.".into()),
        408 | 504 => return Err(TIMED_OUT.into()),
        _ => {
            return Err(
                "Check the local model ID and support for structured Chat Completions.".into(),
            )
        }
    }
    if response
        .content_length()
        .is_some_and(|n| n > MAX_REPLY as u64)
    {
        return Err(TOO_LARGE.into());
    }
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(transport_error)? {
        if bytes.len() + chunk.len() > MAX_REPLY {
            return Err(TOO_LARGE.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| malformed.into())
}

pub(super) async fn catalog(port: u16) -> Result<Vec<String>, String> {
    const INVALID: &str =
        "The server returned an invalid model list. Check support for GET /v1/models.";
    if port == 0 {
        return Err("Choose a local port from 1 to 65535.".into());
    }
    let response = client(Duration::from_secs(5))?
        .get(format!("http://127.0.0.1:{port}/v1/models"))
        .send()
        .await
        .map_err(transport_error)?;
    let reply = receive(response, INVALID).await?;
    let data = reply["data"].as_array().ok_or(INVALID)?;
    if !reply["error"].is_null() || data.len() > 2000 {
        return Err(INVALID.into());
    }
    let mut models = std::collections::BTreeSet::new();
    for row in data {
        let id = row["id"]
            .as_str()
            .filter(|id| super::valid_model(id))
            .ok_or(INVALID)?;
        models.insert(id.to_owned());
    }
    Ok(models.into_iter().collect())
}

async fn post(port: u16, body: Value, timeout: Duration) -> Result<super::Report, String> {
    let response = client(timeout)?
        .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(transport_error)?;
    let reply = receive(response, MALFORMED).await?;
    let [choice] = reply["choices"].as_array().ok_or(MALFORMED)?.as_slice() else {
        return Err(MALFORMED.into());
    };
    let message = &choice["message"];
    if !reply["error"].is_null()
        || !message["refusal"].is_null()
        || !message["function_call"].is_null()
        || message["tool_calls"]
            .as_array()
            .is_some_and(|calls| !calls.is_empty())
        || choice.get("finish_reason").is_some_and(|s| s != "stop")
    {
        return Err(MALFORMED.into());
    }
    message["content"]
        .as_str()
        .and_then(|text| serde_json::from_str(text).ok())
        .filter(Value::is_object)
        .map(|v| (v, super::Usage::parse(&reply["usage"], true)))
        .ok_or_else(|| MALFORMED.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::Arc;
    use std::thread;

    fn endpoint(
        reply: impl FnOnce(TcpStream) + Send + 'static,
    ) -> (u16, thread::JoinHandle<Value>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let (socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(&socket);
            let mut lines = reader.by_ref().lines();
            assert_eq!(
                lines.next().unwrap().unwrap(),
                "POST /v1/chat/completions HTTP/1.1"
            );
            let mut size = None;
            for line in lines {
                let header = line.unwrap().to_ascii_lowercase();
                if header.is_empty() {
                    break;
                }
                assert!(!header.contains("authorization") && !header.contains("cookie"));
                if let Some(value) = header.strip_prefix("content-length: ") {
                    size = Some(value.parse::<usize>().unwrap());
                }
            }
            let mut bytes = vec![0; size.unwrap()];
            reader.read_exact(&mut bytes).unwrap();
            reply(socket);
            listener.set_nonblocking(true).unwrap();
            assert!(listener.accept().is_err(), "unexpected retry");
            serde_json::from_slice(&bytes).unwrap()
        });
        (port, server)
    }

    #[test]
    fn sends_only_approved_text_model_and_schema_and_decodes_chunked_reply() {
        let (port, server) = endpoint(|mut socket| {
            let body = json!({"choices":[{
                "finish_reason":"stop",
                "message":{"content":json!({"summary":"Δ"}).to_string()}
            }]})
            .to_string();
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{:X}\r\n{body}\r\n0\r\n\r\n",
                body.len()
            )
            .unwrap();
        });
        let schema = json!({"type":"object","properties":{"summary":{"type":"string"}}});
        let result = request(
            port,
            "model:7b",
            "Question — Δ?",
            &schema,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(result.0, json!({"summary":"Δ"}));
        let sent = server.join().unwrap();
        assert_eq!(sent["model"], "model:7b");
        assert_eq!(
            sent["messages"],
            json!([{"role":"user","content":"Question — Δ?"}])
        );
        assert_eq!(sent["response_format"]["json_schema"]["schema"], schema);
        assert_eq!(sent["stream"], false);
        assert!(sent.get("tools").is_none());
    }

    #[test]
    fn rejects_redirects_limits_and_malformed_replies_without_exposing_diagnostics() {
        for (status, expected) in [
            ("307 Redirect\r\nLocation: http://127.0.0.1:0/", "redirects"),
            ("401 Unauthorized", "credentials"),
            ("429 Too Many Requests", "quota"),
            ("200 OK", MALFORMED),
            ("200 OK\r\nContent-Length: 1000001", TOO_LARGE),
        ] {
            let (port, server) = endpoint(move |mut socket| {
                let reply = format!("HTTP/1.1 {status}\r\nConnection: close\r\n\r\nsensitive text");
                socket.write_all(reply.as_bytes()).unwrap();
            });
            let error = request(
                port,
                "test",
                "approved",
                &json!({}),
                &AtomicBool::new(false),
            )
            .unwrap_err();
            assert!(error.contains(expected), "{error}");
            assert!(!error.contains("sensitive text"));
            server.join().unwrap();
        }
    }

    #[test]
    fn cancellation_and_timeout_close_stalled_requests() {
        for stop in [true, false] {
            let cancel = Arc::new(AtomicBool::new(false));
            let signal = cancel.clone();
            let (port, server) = endpoint(move |mut socket| {
                if stop {
                    signal.store(true, Ordering::Release);
                }
                // A dropped request closes the socket even without a single response byte.
                match socket.read(&mut [0]) {
                    Ok(0) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {}
                    other => panic!("Local connection remained open: {other:?}"),
                }
            });
            if stop {
                let error = request(port, "test", "approved", &json!({}), &cancel).unwrap_err();
                assert_eq!(error, STOPPED);
            } else {
                let result = tauri::async_runtime::block_on(post(
                    port,
                    json!({}),
                    Duration::from_millis(300),
                ));
                assert_eq!(result.unwrap_err(), TIMED_OUT);
            }
            server.join().unwrap();
        }
    }
}
