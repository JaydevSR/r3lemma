use super::*;

// Whitelist numeric fields only. Provider envelopes can contain account and
// session identifiers and are never part of a worker's structured answer.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Usage {
    input: Option<u64>,
    output: Option<u64>,
    cache_read: Option<u64>,
    cache_write: Option<u64>,
    at: i64,
}

pub(super) fn tokens(value: &Value) -> Option<u64> {
    value.as_u64().filter(|n| *n <= 1_000_000_000)
}
impl Usage {
    pub(super) fn parse(value: &Value, local: bool) -> Option<Self> {
        let (input, output) = if local {
            ("prompt_tokens", "completion_tokens")
        } else {
            ("input_tokens", "output_tokens")
        };
        let usage = Self {
            input: tokens(&value[input]),
            output: tokens(&value[output]),
            cache_read: tokens(&value["cache_read_input_tokens"]),
            cache_write: tokens(&value["cache_creation_input_tokens"]),
            at: time::OffsetDateTime::now_utc().unix_timestamp(),
        };
        (usage.input.is_some() || usage.output.is_some()).then_some(usage)
    }
}
#[derive(Serialize, Debug)]
pub struct Window {
    used: u64,
    minutes: Option<u64>,
    reset: Option<u64>,
}
pub(super) fn windows(result: &Value) -> Vec<Window> {
    ["primary", "secondary"]
        .iter()
        .filter_map(|&key| {
            let row = &result["rateLimits"][key];
            Some(Window {
                used: row["usedPercent"].as_u64().filter(|n| *n <= 100)?,
                minutes: tokens(&row["windowDurationMins"]).filter(|n| *n > 0),
                reset: row["resetsAt"]
                    .as_u64()
                    .filter(|n| *n > 0 && *n < 100_000_000_000),
            })
        })
        .collect()
}
#[test]
fn accepts_only_bounded_usage() {
    let v =
        json!({"input_tokens":123,"output_tokens":-20,"account":"private","diagnostics":"secret"});
    let reported = json!(Usage::parse(&v, false));
    assert_eq!(reported["input"], 123);
    assert!(reported["output"].is_null());
    assert!(!reported.to_string().contains("private"));
    assert!(Usage::parse(&v, true).is_none());
    assert!(Usage::parse(&json!({"input_tokens":"bad","output_tokens":1e14}), false).is_none());
    assert!(windows(&json!({"rateLimits":{"primary":{"usedPercent":101}}})).is_empty());
    assert_eq!(
        windows(&json!({"rateLimits":{"secondary":{"usedPercent":9,"resetsAt":"bad"}}}))[0].reset,
        None
    );
}
