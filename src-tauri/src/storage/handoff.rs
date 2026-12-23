use super::*;
use std::io::Write;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Handoff {
    id: String,
    revision: i64,
    finding: String,
    title: String,
    sections: Vec<(String, String)>,
}
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
impl Handoff {
    fn render(&self) -> String {
        let title = escape(&self.title);
        let styles = include_str!("../../../src/desktop/finding.css");
        let mut html = format!(
            r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><style>{styles}</style></head>
<body class="finding-record"><header>r3lemma · Finding review</header><main><h1>{title}</h1>"#
        );
        for (heading, body) in &self.sections {
            html.push_str(&format!(
                "<section><h2>{}</h2><p>{}</p></section>",
                escape(heading),
                escape(body)
            ));
        }
        html.push_str("</main><footer>Selected excerpts only. A digest identifies recorded bytes. It does not establish that a calculation was performed.</footer></body></html>");
        html
    }
}
impl Storage {
    pub fn export_section(
        &self,
        id: String,
        revision: i64,
        section: &str,
        destination: &str,
    ) -> Result<(), String> {
        let path = Path::new(destination);
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("md"))
        {
            return Err("Choose a new Markdown (.md) file.".into());
        }
        self.transaction(id, |_, project| {
            let item = project
                .document
                .items
                .iter()
                .find(|i| i.id == section && i.kind == "Section")
                .filter(|i| project.revision == revision && !i.summary.trim().is_empty())
                .ok_or("Reopen the section and check its saved wording before exporting.")?;
            let mut out = NamedTempFile::new_in(path.parent().ok_or("Choose a folder.")?)
                .map_err(|e| e.to_string())?;
            write!(out, "# {}\n\n{}\n", item.title, item.summary).map_err(|e| e.to_string())?;
            out.as_file().sync_all().map_err(|e| e.to_string())?;
            out.persist_noclobber(path)
                .map_err(|_| "Choose a new name in a writable folder.")?;
            Ok(((), false))
        })?;
        Ok(())
    }

    pub fn handoff(
        &self,
        record: Handoff,
        destination: Option<String>,
        approved: Option<String>,
    ) -> Result<String, String> {
        let html = record.render();
        let (_, html) = self.transaction(record.id, |_, p| {
            if p.revision != record.revision
                || !p
                    .document
                    .items
                    .iter()
                    .any(|i| i.id == record.finding && i.kind == "Result")
            {
                return Err("The project changed. Prepare a fresh preview.".into());
            }
            if let Some(name) = destination {
                if approved.as_deref() != Some(&html) {
                    return Err("Selections changed. Preview the finding again.".into());
                }
                let path = Path::new(&name);
                if !path.is_absolute()
                    || !path
                        .extension()
                        .is_some_and(|s| s.eq_ignore_ascii_case("html"))
                {
                    return Err("Choose a local .html destination.".into());
                }
                let mut temp = NamedTempFile::new_in(path.parent().ok_or("Choose a folder.")?)
                    .map_err(|e| e.to_string())?;
                temp.write_all(html.as_bytes()).map_err(|e| e.to_string())?;
                temp.as_file().sync_all().map_err(|e| e.to_string())?;
                temp.persist_noclobber(path)
                    .map_err(|_| "Choose a new file name in a writable folder.")?;
            }
            Ok((html, false))
        })?;
        Ok(html)
    }
}

#[test]
fn export_checks_the_saved_section_and_never_overwrites() {
    let tmp = tempfile::tempdir().unwrap();
    let store = Storage::new(tmp.path().join("registry"));
    let mut doc = super::record_tests::review_fixture();
    let id = doc.root().id.clone();
    let root = doc.items.iter_mut().find(|i| i.id == id).unwrap();
    root.summary = "Measured **α** and $Q$.".into();
    root.guidance = "Private".into();
    let title = root.title.clone();
    let p = store
        .install(tmp.path().to_str().unwrap().into(), doc)
        .unwrap();
    let path = tmp.path().join("section.md");
    let save = |revision| {
        store.export_section(p.document.id.clone(), revision, &id, path.to_str().unwrap())
    };
    assert!(save(p.revision + 1).is_err());
    save(p.revision).unwrap();
    assert!(save(p.revision).is_err());
    assert_eq!(
        fs::read_to_string(path).unwrap(),
        format!("# {title}\n\nMeasured **α** and $Q$.\n")
    );
}

#[test]
fn handoff_is_inert_and_never_overwrites() {
    let tmp = tempfile::tempdir().unwrap();
    let store = Storage::new(tmp.path().join("registry"));
    let path = tmp.path().join("review.html");
    let project = tempfile::tempdir().unwrap();
    let mut doc = super::record_tests::review_fixture();
    doc.items[2].kind = "Result".into();
    let finding = doc.items[2].id.clone();
    let p = store
        .install(project.path().to_str().unwrap().into(), doc)
        .unwrap();
    let make = || Handoff {
        id: p.document.id.clone(),
        revision: p.revision,
        finding: finding.clone(),
        title: "Q — Δ <script>".into(),
        sections: vec![("A".into(), "<img src='http://invalid'>".into())],
    };
    let name = || Some(path.to_str().unwrap().to_string());
    let html = store.handoff(make(), None, None).unwrap();
    assert!(!html.contains("<script") && !html.contains("<img") && html.contains("Δ"));
    assert!(html.contains("@media print") && html.contains("forced-colors"));
    assert!(html.contains("default-src 'none'") && !html.contains("url("));
    assert!(store.handoff(make(), name(), Some("other".into())).is_err());
    store.handoff(make(), name(), Some(html.clone())).unwrap();
    assert!(store.handoff(make(), name(), Some(html.clone())).is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), html);
    let mut stale = make();
    stale.revision += 1;
    assert!(store.handoff(stale, None, None).is_err());
}
