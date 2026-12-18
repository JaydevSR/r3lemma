//! T3 Code v0.1.16 model discovery adapted for text-only native drivers.
//! See ClaudeModelCatalog.ts, ClaudeProvider.ts, codexModelCatalog.ts and CodexProvider.ts.
//! Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
use super::super::{valid_model, Model};
use super::{claude_probe, codex_probe, inspect};
use semver::Version;
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;
use std::sync::LazyLock;

// Exact upstream snapshot, independent of the development checkout.
static MANIFEST: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("model-manifest.json")).expect("bundled T3 Code manifest")
});

pub(super) fn levels(provider: &str) -> &'static [&'static str] {
    match provider {
        "codex" => &["minimal", "low", "medium", "high", "xhigh", "max"],
        "claude" => &["low", "medium", "high", "xhigh", "max"],
        _ => &[],
    }
}

pub(super) fn discover(
    exe: &Path,
    provider: &str,
    help: &str,
    refresh: bool,
) -> (Vec<Model>, String) {
    let version = inspect(exe, &["--version"]).ok().and_then(|s| {
        s.trim_start_matches("codex-cli ")
            .split_whitespace()
            .next()
            .and_then(|v| Version::parse(v.trim_start_matches('v')).ok())
    });
    if provider == "codex" {
        let bundle = bundled_codex(exe);
        let reported = if refresh {
            codex_probe::probe(exe, false)
        } else {
            None
        };
        let mut models = codex_models(bundle.as_deref().unwrap_or_default(), reported.as_deref());
        let note = if models.is_empty() {
            "No model list available. Refresh providers or add a model ID manually."
        } else if reported.is_some() {
            "Models reported by Codex and its bundled catalog. Account access may vary."
        } else if refresh {
            "Codex did not return its model list. Showing bundled models."
        } else {
            "Models bundled with Codex. Refresh providers to check the CLI’s model list."
        };
        let mut note = note.to_owned();
        if let Some(version) = version {
            if let Some(hint) = codex_update_hint(&models, &version) {
                note.push_str(&hint);
            }
        }
        models.truncate(256);
        return (models, note);
    }
    let reported = if refresh
        && ["--input-format", "--output-format", "--verbose"]
            .iter()
            .all(|flag| {
                help.split_whitespace()
                    .any(|w| w.trim_end_matches(',') == *flag)
            }) {
        claude_probe::probe(exe)
    } else {
        None
    };
    let (models, mut note) = claude_models(version.as_ref(), help, reported.as_deref());
    note.push_str(match (refresh, reported.is_some()) {
        (_, true) => " Catalog combined with Claude Code’s model list. Account access may vary.",
        (true, false) => " Claude Code did not return a model list. Showing bundled models.",
        _ => " Refresh providers to include models reported by the CLI.",
    });
    (models, note)
}

fn bundled_codex(exe: &Path) -> Option<String> {
    // The unqualified command may refresh the catalog from the network.
    let help = inspect(exe, &["debug", "models", "--help"]).ok()?;
    if !help.split_whitespace().any(|word| word == "--bundled") {
        return None;
    }
    inspect(exe, &["debug", "models", "--bundled"]).ok()
}

fn label<'a>(name: &'a Value, id: &'a str) -> &'a str {
    name.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 128 && !s.contains(char::is_control))
        .unwrap_or(id)
}

fn rows(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn codex_family(id: &str) -> &str {
    if id.starts_with("openai.gpt-") {
        &id["openai.".len()..]
    } else {
        id
    }
}

// Codex knows its own available models. The manifest can explain a missing
// model, but must never add one or hide a model the CLI actually returned.
fn codex_update_hint(models: &[Model], version: &Version) -> Option<String> {
    rows(&MANIFEST["providers"]["codex"]["models"])
        .iter()
        .find_map(|entry| {
            let id = entry["slug"].as_str()?;
            if entry["status"] != "current" || models.iter().any(|m| codex_family(&m.info.id) == id)
            {
                return None;
            }
            let min = Version::parse(entry["adapter"]["codex"]["minVersion"].as_str()?).ok()?;
            let name = label(&entry["name"], id);
            (version < &min).then(|| format!(" Update Codex to {min} or later for {name}."))
        })
}

fn codex_models(raw: &str, reported: Option<&[Value]>) -> Vec<Model> {
    let bundle: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
    let mut seen = HashSet::new();
    let mut models = vec![];
    // model/list uses the wire model (not the provider's row id) and
    // camelCase fields. The bundled metadata uses snake_case.
    for (live, entries) in [
        (true, reported.unwrap_or_default()),
        (false, rows(&bundle["models"])),
    ] {
        for entry in entries {
            let Some(id) = entry[if live { "model" } else { "slug" }].as_str() else {
                continue;
            };
            if !valid_model(id) || !seen.insert(id) {
                continue;
            }
            if (live && entry["hidden"] == true) || (!live && entry["visibility"] != "list") {
                continue;
            }
            let mut model = Model::plain(id, if live { "reported" } else { "bundled" });
            let (name, efforts, key, tiers, speeds) = if live {
                (
                    "displayName",
                    "supportedReasoningEfforts",
                    "reasoningEffort",
                    "serviceTiers",
                    "additionalSpeedTiers",
                )
            } else {
                (
                    "display_name",
                    "supported_reasoning_levels",
                    "effort",
                    "service_tiers",
                    "additional_speed_tiers",
                )
            };
            model.info.capacity = super::super::usage::tokens(
                &entry[if live {
                    "contextWindow"
                } else {
                    "context_window"
                }],
            )
            .filter(|n| *n > 0);
            model.info.observed = Some(time::OffsetDateTime::now_utc().unix_timestamp());
            model.info.name = label(&entry[name], id).into();
            if let Some(metadata) = rows(&MANIFEST["providers"]["codex"]["models"])
                .iter()
                .find(|row| row["slug"] == codex_family(id))
            {
                model.info.legacy = metadata["status"] == "legacy";
                if model.info.name == id {
                    model.info.name = label(&metadata["name"], id).into();
                }
            }
            model.info.efforts = levels("codex")
                .iter()
                .filter(|&&e| rows(&entry[efforts]).iter().any(|item| item[key] == e))
                .map(|&s| s.to_owned())
                .collect();
            let tiers = rows(&entry[tiers]);
            model.info.priority = if tiers.is_empty() {
                rows(&entry[speeds])
                    .iter()
                    .any(|id| id == "fast" || id == "priority")
            } else {
                tiers
                    .iter()
                    .any(|tier| tier["id"] == "priority" || tier["id"] == "fast")
            };
            models.push(model);
        }
    }
    models
}

// Inspect --effort only for flags the text-only adapter can pass unchanged.
// --model contains examples and must never be treated as a model catalog.
fn cli_efforts(help: &str) -> Vec<&'static str> {
    let mut lines = help
        .lines()
        .map(str::trim)
        .skip_while(|line| line.split_whitespace().next() != Some("--effort"));
    let Some(first) = lines.next() else {
        return vec![];
    };
    let description = std::iter::once(first)
        .chain(lines.take_while(|line| !line.is_empty() && !line.starts_with('-')))
        .collect::<Vec<_>>()
        .join(" ");
    levels("claude")
        .iter()
        .copied()
        .filter(|level| {
            description
                .split(|c: char| !c.is_ascii_alphabetic())
                .any(|s| s == *level)
        })
        .collect()
}

fn claude_models(
    version: Option<&Version>,
    help: &str,
    reported: Option<&[Value]>,
) -> (Vec<Model>, String) {
    let catalog = &MANIFEST["providers"]["claudeAgent"];
    let allowed = cli_efforts(help);
    let mut models = Vec::new();
    let mut known = HashSet::new();
    let mut note = match version {
        Some(v) => format!("Claude Code {v}."),
        None => "Could not read the Claude Code version. Models requiring a specific version are hidden.".into(),
    };
    let mut required = None;
    for entry in rows(&catalog["models"]) {
        let id = entry["slug"].as_str().expect("bundled Claude model id");
        let mut model = Model::plain(id, "bundled");
        model.info.name = label(&entry["name"], id).into();
        model.info.aliases = rows(&entry["aliases"])
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        model.info.legacy = entry["status"] == "legacy";
        // Register even incompatible rows, so a reported alias cannot bypass
        // the manifest's version checks.
        known.insert(id.to_ascii_lowercase());
        known.extend(model.info.aliases.iter().map(|s| s.to_ascii_lowercase()));
        let compat = &entry["adapter"]["claudeCode"];
        let bound = |key: &str| {
            compat[key]
                .as_str()
                .map(|v| Version::parse(v).expect("bundled version"))
        };
        if let Some(min) = bound("minVersion") {
            if version.is_none_or(|v| v < &min) {
                if !model.info.legacy && required.as_ref().is_none_or(|(v, _)| &min < v) {
                    required = Some((min, model.info.name));
                }
                continue;
            }
        }
        if bound("maxVersionExclusive").is_some_and(|max| version.is_none_or(|v| v >= &max)) {
            continue;
        }
        let profile = &catalog["profiles"][entry["profile"].as_str().expect("bundled profile")];
        if let Some(effort) = rows(&profile["capabilities"]["optionDescriptors"])
            .iter()
            .find(|d| d["id"] == "effort")
        {
            // T3 maps some UI options to a different CLI value. Offer each
            // actual wire level once so the reviewed option is what we send.
            let map = &profile["adapter"]["claudeCode"]["effortMap"];
            model.info.efforts = allowed
                .iter()
                .copied()
                .filter(|&level| {
                    rows(&effort["options"])
                        .iter()
                        .filter_map(|o| o["id"].as_str())
                        .filter(|s| levels("claude").contains(s))
                        .any(|s| map.get(s).map_or(Some(s), Value::as_str) == Some(level))
                })
                .map(str::to_owned)
                .collect();
        }
        models.push(model);
    }
    if let (Some(_), Some((min, name))) = (version, required) {
        note.push_str(&format!(" Update to {min} or later for {name}."));
    }
    if let Some(reported) = reported {
        apply_claude_routes(&mut models, &mut known, reported);
        merge_claude(&mut models, &mut known, reported, &allowed);
    }
    models.sort_by_key(|model| model.info.legacy);
    (models, note)
}

fn strip_context(s: &str) -> &str {
    let s = s.trim();
    if s.ends_with(']') {
        if let Some((id, _)) = s.rsplit_once('[') {
            return id.trim();
        }
    }
    s
}

// T3's withClaudeCodeModelRoutes maps a backend-specific model to the value
// Claude Code accepts. Do this before selection, so the exact argument appears
// in the approval, the history and the eventual --model invocation.
fn backend_base(id: &str) -> &str {
    let (prefix, name) = id.split_once("anthropic.").unwrap_or(("", id));
    let name = if prefix.is_empty()
        || prefix.strip_suffix('.').is_some_and(|s| {
            !s.is_empty() && s.bytes().all(|c| c.is_ascii_lowercase() || c == b'-')
        }) {
        name
    } else {
        id
    };
    let name = name.split_once('@').map_or(name, |(s, _)| s);
    name.rsplit_once("-v")
        .filter(|(_, suffix)| {
            suffix
                .split(':')
                .all(|part| !part.is_empty() && part.bytes().all(|c| c.is_ascii_digit()))
        })
        .map_or(name, |(s, _)| s)
}

fn without_date(id: &str) -> &str {
    id.rsplit_once('-')
        .filter(|(_, tag)| tag.len() == 8 && tag.bytes().all(|c| c.is_ascii_digit()))
        .map_or(id, |(s, _)| s)
}

fn recognized(known: &HashSet<String>, id: &str) -> bool {
    let base = backend_base(id);
    known.contains(id) || known.contains(base) || known.contains(without_date(base))
}

fn apply_claude_routes(models: &mut [Model], known: &mut HashSet<String>, reported: &[Value]) {
    for row in reported {
        let Some(slug) = row["value"].as_str().map(strip_context) else {
            continue;
        };
        if !valid_model(slug) || slug.eq_ignore_ascii_case("default") {
            continue;
        }
        let wire =
            strip_context(row["resolvedModel"].as_str().unwrap_or(slug)).to_ascii_lowercase();
        let base = backend_base(&wire);
        if base == wire {
            continue;
        }
        let Some(index) = models
            .iter()
            .position(|m| m.info.matches(base) || m.info.matches(without_date(base)))
        else {
            continue;
        };
        // Keep the first route for a version and never shadow another row.
        if models[index].source == "reported" || models.iter().any(|m| m.info.id == slug) {
            continue;
        }
        for model in models.iter_mut() {
            model.info.aliases.retain(|alias| alias != slug);
        }
        let model = &mut models[index];
        let canonical = std::mem::replace(&mut model.info.id, slug.to_owned());
        model.info.aliases.push(canonical);
        model.source = "reported";
        known.insert(slug.to_ascii_lowercase());
    }
}

fn merge_claude(
    models: &mut Vec<Model>,
    known: &mut HashSet<String>,
    reported: &[Value],
    allowed: &[&str],
) {
    for row in reported {
        if models.len() >= 256 {
            break;
        }
        let Some(slug) = row["value"].as_str().map(strip_context) else {
            continue;
        };
        if !valid_model(slug) || slug.eq_ignore_ascii_case("default") {
            continue;
        }
        let resolved = strip_context(row["resolvedModel"].as_str().unwrap_or_default());
        let value_id = slug.to_ascii_lowercase();
        let resolved_id = resolved.to_ascii_lowercase();
        let family = matches!(value_id.as_str(), "fable" | "opus" | "sonnet" | "haiku");
        let routed = family && valid_model(resolved) && !recognized(known, &resolved_id);
        if !routed && (recognized(known, &value_id) || recognized(known, &resolved_id)) {
            continue;
        }
        let id = if routed { resolved } else { slug };
        known.insert(value_id);
        if !resolved_id.is_empty() {
            known.insert(resolved_id);
        }
        let mut model = Model::plain(id, "reported");
        model.info.capacity = super::super::usage::tokens(&row["contextWindow"]).filter(|n| *n > 0);
        model.info.observed = Some(time::OffsetDateTime::now_utc().unix_timestamp());
        if !routed {
            model.info.name = label(&row["displayName"], id).into();
        }
        if row["supportsEffort"] == true {
            model.info.efforts = allowed
                .iter()
                .copied()
                .filter(|&e| rows(&row["supportedEffortLevels"]).iter().any(|o| o == e))
                .map(str::to_owned)
                .collect();
        }
        models.push(model);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    const HELP: &str =
        "--effort <level>\n   (low, medium, high, xhigh, max, ultracode)\n--model <id>   'opus'";

    #[test]
    fn claude_version_gates_cannot_be_bypassed_by_reported_aliases() {
        let current = Version::new(2, 1, 284);
        let (models, note) = claude_models(
            Some(&current),
            HELP,
            Some(&[
                json!({"value":"fable","resolvedModel":"claude-fable-5-2"}),
                json!({"value":"haiku","resolvedModel":"claude-haiku-5-5[1m]"}),
                json!({"value":"claude-haiku-5-5"}),
            ]),
        );
        assert!(note.contains("2.1.293"));
        let ids = models
            .iter()
            .filter(|m| !m.info.legacy)
            .map(|m| m.info.id.as_str())
            .collect::<Vec<_>>();
        assert_eq!(ids, ["claude-opus-5-5", "claude-sonnet-5-5"]);
        let (older, _) = claude_models(Some(&Version::new(2, 1, 283)), HELP, None);
        assert!(!older.iter().any(|m| m.info.matches("sonnet")));
    }

    #[test]
    fn claude_profiles_are_intersected_with_actual_wire_efforts() {
        let (list, _) = claude_models(Some(&Version::new(2, 1, 351)), HELP, None);
        let model = |id| &list.iter().find(|m| m.info.matches(id)).unwrap().info;
        assert_eq!(model("sonnet").id, "claude-sonnet-5-5");
        assert_eq!(
            model("claude-sonnet-4-6").efforts,
            ["low", "medium", "high"]
        );
        assert_eq!(
            model("claude-opus-4-7").efforts,
            ["low", "medium", "high", "max"]
        );
        assert!(model("claude-haiku-4-5-20251001").efforts.is_empty());
        let (older, _) = claude_models(
            Some(&Version::new(2, 1, 351)),
            "--effort (low, high)\n--other max",
            None,
        );
        assert_eq!(older[0].info.efforts, ["low", "high"]);
        let (none, _) = claude_models(Some(&Version::new(2, 1, 351)), "--other max", None);
        assert!(none.iter().all(|m| m.info.efforts.is_empty()));
    }

    #[test]
    fn claude_reported_models_remove_duplicates_and_unsafe_options() {
        let (models, _) = claude_models(
            Some(&Version::new(2, 1, 351)),
            HELP,
            Some(&[
                json!({"value":"default","resolvedModel":"private"}),
                json!({"value":"haiku","resolvedModel":"claude-haiku-4-5-20251001"}),
                json!({"value":"sonnet","resolvedModel":"new-route[1m]","supportsEffort":true,
                   "supportedEffortLevels":["high","ultrathink","ultracode","max","high"]}),
                json!({"value":"NEW-ROUTE"}),
                json!({"value":"id","displayName":"bad\nname","supportedEffortLevels":["high"]}),
                json!({"value":"unsafe?x=y"}),
            ]),
        );
        let extra = models
            .iter()
            .filter(|m| m.source == "reported")
            .collect::<Vec<_>>();
        assert_eq!(extra.len(), 2);
        assert_eq!(extra[0].info.id, "new-route");
        assert_eq!(extra[0].info.efforts, ["high", "max"]);
        assert_eq!(extra[1].info.name, "id");
        assert!(extra[1].info.efforts.is_empty());
    }

    #[test]
    fn claude_gateway_selection_uses_the_reported_cli_argument() {
        let (models, _) = claude_models(
            Some(&Version::new(2, 1, 351)),
            HELP,
            Some(&[
                json!({"value":"default","resolvedModel":"us.anthropic.claude-opus-4-6-v1:0"}),
                json!({"value":"opus[1m]","resolvedModel":"us.anthropic.claude-opus-4-6-v1:0"}),
                json!({"value":"second","resolvedModel":"eu.anthropic.claude-opus-4-6-v1:0"}),
                json!({"value":"claude-sonnet-4-6@20260217"}),
            ]),
        );
        for (canonical, route) in [
            ("claude-opus-4-6", "opus"),
            ("claude-sonnet-4-6", "claude-sonnet-4-6@20260217"),
        ] {
            let model = models.iter().find(|m| m.info.matches(canonical)).unwrap();
            assert_eq!(model.info.id, route);
            assert_eq!(model.source, "reported");
            assert_eq!(models.iter().filter(|m| m.info.matches(route)).count(), 1);
            assert!(model.info.legacy);
        }
        assert!(!models.iter().any(|m| m.info.matches("second")));
    }

    #[test]
    fn codex_tracks_version_hints_and_legacy_families_without_guessing_availability() {
        let version = Version::new(0, 177, 2);
        let hint = codex_update_hint(&[], &version).unwrap();
        assert!(hint.contains("0.177.3") && hint.contains("GPT-6.3 Astra"));
        let models = codex_models(
            "",
            Some(&[
                json!({"model":"openai.gpt-5.5"}),
                json!({"model":"openai.gpt-6.3-astra", "displayName":"Provider label"}),
            ]),
        );
        assert_eq!(models.len(), 2);
        assert!(models[0].info.legacy);
        assert_eq!(models[0].info.name, "GPT-5.5");
        assert_eq!(models[1].info.name, "Provider label");
        assert!(codex_update_hint(&models, &version).is_none());
    }

    #[test]
    fn codex_live_metadata_overrides_bundle_without_reintroducing_hidden_models() {
        let bundled = json!({"models":[{"slug":"x","visibility":"list"},{"slug":"private","visibility":"list"}]});
        let list = codex_models(
            &bundled.to_string(),
            Some(&[
                json!({"model":"private","hidden":true}),
                json!({"model":"x","displayName":"Live","serviceTiers":[{"id":"priority"}],
                "supportedReasoningEfforts":[{"reasoningEffort":"high"},{"reasoningEffort":"unknown"}]}),
                json!({"model":"--flag"}),
                json!({"model":"y","additionalSpeedTiers":["fast"]}),
            ]),
        );
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].info.name, "Live");
        assert_eq!(list[0].info.efforts, ["high"]);
        assert!(list
            .iter()
            .all(|m| m.info.priority && m.source == "reported"));
    }
}
