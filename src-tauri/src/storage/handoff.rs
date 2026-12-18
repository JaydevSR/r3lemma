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
        let mut html = format!(
            r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><style>body{{margin:3rem auto;max-width:45rem;padding:0 6%;font:17px/1.6 system-ui;color:#162640;background:#fff;overflow-wrap:anywhere}}header{{border-top:5px solid #244e87;padding-top:1rem;color:#315b90}}h1{{line-height:1.2}}h2{{border-top:1px solid #ccd7e4;padding-top:1em;font-size:1.08rem}}p{{white-space:pre-wrap}}footer{{font-size:.85em;color:#476081;margin-top:3rem}}</style></head>
<body><header>r3lemma · Finding review</header><main><h1>{title}</h1>"#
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
    assert!(store.handoff(make(), name(), Some("other".into())).is_err());
    store.handoff(make(), name(), Some(html.clone())).unwrap();
    assert!(store.handoff(make(), name(), Some(html.clone())).is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), html);
    let mut stale = make();
    stale.revision += 1;
    assert!(store.handoff(stale, None, None).is_err());
}
