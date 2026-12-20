//! Display-only files. Parse an allowlist before returning any values to a
//! window, and serialize a fresh document before a no-clobber export.
use super::*;
use serde::Deserialize;
use std::io::{Read, Write};

const MAX: u64 = 4096;
const INVALID: &str =
    "Unsupported display preset. Choose a version 1 JSON file with only valid display fields.";

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Preset {
    version: u8,
    name: String,
    values: Display,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Display {
    version: u8,
    size: u8,
    width: u16,
    contrast: bool,
    theme: String,
    pane: u16,
    compact: bool,
    folders: bool,
    more: Vec<String>,
}

fn validate(p: &Preset) -> Result<(), String> {
    let d = &p.values;
    let mut ids = std::collections::HashSet::new();
    if p.version != 1
        || d.version != 1
        || p.name.trim() != p.name
        || p.name.is_empty()
        || p.name
            .chars()
            .any(|c| c.is_control() || "<>:/\\".contains(c))
        || p.name.encode_utf16().count() > 48
        || !matches!(d.size, 13 | 15 | 17 | 19 | 22)
        || !matches!(d.width, 560 | 720 | 900 | 1200)
        || !matches!(d.theme.as_str(), "system" | "light" | "dark")
        || !(210..=480).contains(&d.pane)
        || d.more.iter().any(|s| {
            !matches!(
                s.as_str(),
                "create" | "restore" | "import" | "backup" | "export"
            ) || !ids.insert(s)
        })
    {
        return Err(INVALID.into());
    }
    Ok(())
}
fn path(name: &str) -> Result<&Path, String> {
    let path = Path::new(name);
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("json"))
    {
        return Err("Choose a local JSON file using its full path.".into());
    }
    Ok(path)
}
pub(crate) fn read(source: String) -> Result<Preset, String> {
    let path = path(&source)?;
    let info = selections::regular(path)?;
    if !info.is_file() || info.len() > MAX {
        return Err("Choose a regular preset file up to 4 KiB.".into());
    }
    let mut bytes = Vec::new();
    backup::regular_file(path)
        .map_err(|_| "Select a readable file without links.")?
        .take(MAX + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Unable to read the preset file.")?;
    if bytes.len() as u64 > MAX {
        return Err(INVALID.into());
    }
    let preset: Preset = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    validate(&preset)?;
    Ok(preset)
}

pub(crate) fn write(destination: String, preset: Preset) -> Result<(), String> {
    validate(&preset)?;
    let path = path(&destination)?;
    let folder = path.parent().ok_or("Choose a local folder.")?;
    selections::regular(folder)?;
    let bytes = serde_json::to_vec_pretty(&preset).map_err(|_| INVALID)?;
    let mut temp = NamedTempFile::new_in(folder).map_err(|_| "Choose a writable preset folder.")?;
    temp.write_all(&bytes)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "Unable to write the preset.")?;
    temp.persist_noclobber(path)
        .map_err(|_| "Choose a new file name in a writable folder.")?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_display_fields_only_and_no_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("view.json").to_string_lossy().to_string();
        let value = serde_json::json!({"version":1,"name":"Reading","values":{"version":1,"size":15,"width":720,"contrast":true,"theme":"system","pane":260,"compact":false,"folders":true,"more":["import"]}});
        write(file.clone(), serde_json::from_value(value.clone()).unwrap()).unwrap();
        assert_eq!(
            serde_json::to_value(read(file.clone()).unwrap()).unwrap(),
            value
        );
        assert!(write(file.clone(), serde_json::from_value(value.clone()).unwrap()).is_err());
        for (key, bad) in [
            ("pane", serde_json::json!(900)),
            ("command", serde_json::json!("echo")),
            ("more", serde_json::json!(["import", "import"])),
            ("contrast", serde_json::json!(1)),
        ] {
            let mut modified = value.clone();
            modified["values"][key] = bad;
            fs::write(&file, modified.to_string()).unwrap();
            assert!(read(file.clone()).is_err())
        }
        fs::write(&file, vec![0; 4097]).unwrap();
        assert!(read(file).is_err())
    }
}
