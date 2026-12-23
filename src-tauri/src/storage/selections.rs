//! Transient file-picker grants. Selecting a folder lists names and metadata.
//! Only individual choices are decoded. Absolute paths never enter the journal,
//! provider request, backups or restored permissions.
use super::*;
use std::collections::HashMap;
use std::io::Read;

const SIZE: u64 = 500_000;
const LIMIT: usize = 500;
#[derive(Clone)]
pub(super) struct TextGrant {
    pub(super) path: PathBuf,
    name: String,
    root: PathBuf,
}
pub(super) type Files = HashMap<String, TextGrant>;

#[derive(Debug, Serialize)]
pub struct Candidate {
    name: String,
    token: Option<String>,
    problem: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SelectedText {
    name: String,
    text: String,
    digest: String,
}

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Binding {
    pub id: String,
    pub(super) token: String,
    pub(super) digest: String,
    // UTF-8 byte offsets in the canonical text shown by read_text_file.
    start: usize,
    end: usize,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProjectSource {
    pub(super) title: String,
    pub(super) excerpt: conversation::Excerpt,
    binding: Binding,
}

impl ProjectSource {
    pub(super) fn locator(&self) -> String {
        format!("{} · {}", self.excerpt.title, self.excerpt.locator)
    }

    pub(super) fn insert(&self, doc: &mut Document) {
        let mut note = outline::item(&self.excerpt.id, self.title.trim(), "Note", &doc.updated);
        note.summary.clone_from(&self.excerpt.text);
        doc.links.push(records::Link {
            id: Uuid::new_v4().to_string(),
            from: doc.root().id.clone(),
            to: note.id.clone(),
            label: "Uses".into(),
            locator: Some(self.locator()),
        });
        doc.items.push(note);
    }
}

pub(super) fn regular(path: &Path) -> Result<fs::Metadata, String> {
    if !path.is_absolute()
        || path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Choose a local file or folder.".into());
    }
    for part in path.ancestors() {
        let meta = fs::symlink_metadata(part).map_err(|_| "Unavailable or unreadable.")?;
        if backup::linked(&meta) {
            return Err("Links and junctions are excluded.".into());
        }
    }
    fs::symlink_metadata(path).map_err(|_| "Unavailable or unreadable.".into())
}
fn allowed(path: &Path, m: &fs::Metadata) -> Result<(), String> {
    if !m.is_file() {
        return Err("Only regular text files are supported.".into());
    }
    if m.len() > SIZE {
        return Err("Over 500 KB. Paste an excerpt instead.".into());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "txt" | "md" | "markdown" | "mdx" | "rst" | "tex" | "bib" | "csv" | "tsv" | "json"
        | "jsonl" | "yaml" | "yml" | "toml" | "xml" | "html" | "css" | "js" | "jsx" | "mjs"
        | "ts" | "tsx" | "c" | "cc" | "cpp" | "h" | "hpp" | "go" | "py" | "jl" | "rs" | "r"
        | "m" | "f" | "f90" | "java" | "kt" | "cs" | "scala" | "swift" | "rb" | "php" | "sh"
        | "ps1" | "sql" | "ipynb" | "log" | "dat" | "org" | "typ" => Ok(()),
        "pdf" => Err("PDF · paste a text excerpt with its page number.".into()),
        _ => Err("Unsupported format. Paste a text excerpt instead.".into()),
    }
}

fn visit(
    path: &Path,
    base: &Path,
    depth: usize,
    files: &mut Vec<(Candidate, PathBuf)>,
    remaining: &mut usize,
) {
    if *remaining == 0 {
        return;
    }
    *remaining -= 1;
    let name = path
        .strip_prefix(base)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/");
    let inspect = || -> Result<Option<fs::ReadDir>, String> {
        let metadata = regular(path)?;
        if metadata.is_dir() {
            if depth >= 10 {
                return Err("Deeper folders omitted. Select a smaller folder.".into());
            }
            return fs::read_dir(path)
                .map(Some)
                .map_err(|_| "Unreadable folder.".into());
        }
        allowed(path, &metadata)?;
        Ok(None)
    };
    let problem = match inspect() {
        Ok(Some(entries)) => {
            for entry in entries {
                if *remaining == 0 {
                    break;
                }
                match entry {
                    Ok(child) => visit(&child.path(), base, depth + 1, files, remaining),
                    Err(_) => {
                        *remaining -= 1;
                        files.push((
                            Candidate {
                                name: "Unreadable entry".into(),
                                problem: Some("Could not inspect a folder entry.".into()),
                                token: None,
                            },
                            PathBuf::new(),
                        ));
                    }
                }
            }
            return;
        }
        Ok(None) => None,
        Err(reason) => Some(reason),
    };
    let token = problem.is_none().then(|| Uuid::new_v4().to_string());
    files.push((
        Candidate {
            name,
            token,
            problem,
        },
        path.into(),
    ));
}

impl Storage {
    pub fn list_text_files(&self, paths: Vec<String>) -> Result<Vec<Candidate>, String> {
        let mut files = vec![];
        let mut remaining = LIMIT;
        for raw in paths {
            let path = Path::new(&raw);
            if let Some(base) = path.parent() {
                let mut entries = Vec::new();
                visit(path, base, 0, &mut entries, &mut remaining);
                files.extend(
                    entries
                        .into_iter()
                        .map(|(row, file)| (row, file, path.to_path_buf())),
                );
            } else {
                return Err("Select a folder below the drive root.".into());
            }
            if remaining == 0 {
                break;
            }
        }
        let mut selected = self
            .selections
            .lock()
            .map_err(|_| "Cannot check selections.")?;
        let mut rows = vec![];
        for (candidate, path, root) in files {
            if let Some(token) = &candidate.token {
                selected.insert(
                    token.clone(),
                    TextGrant {
                        path,
                        name: candidate.name.clone(),
                        root,
                    },
                );
            }
            rows.push(candidate);
        }
        rows.sort_by(|a, b| a.name.cmp(&b.name));
        if remaining == 0 {
            rows.push(Candidate {
                name: "Listing limit".into(),
                problem: Some(
                    "Stopped at 500 entries. Choose a smaller folder to inspect the rest.".into(),
                ),
                token: None,
            })
        }
        Ok(rows)
    }
    pub fn read_text_file(&self, token: String) -> Result<SelectedText, String> {
        let TextGrant { path, name, .. } = self
            .selections
            .lock()
            .map_err(|_| "Cannot check selections.")?
            .get(&token)
            .cloned()
            .ok_or("Choose the file again.")?;
        let info = regular(&path)?;
        allowed(&path, &info)?;
        let mut bytes = vec![];
        let file = backup::regular_file(&path)
            .map_err(|_| "Unreadable file or hard link. Select a regular file.")?;
        file.take(SIZE + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "Could not read the selected text.")?;
        if bytes.len() as u64 > SIZE {
            return Err("File grew beyond 500 KB. Paste an excerpt.".into());
        }
        let digest = backup::checksum(&bytes);
        let text = String::from_utf8(bytes)
            .map_err(|_| "Binary or non-UTF-8 file. Paste a text excerpt.")?;
        if text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
        {
            return Err("Binary content is excluded.".into());
        }
        let text = text
            .trim_start_matches('\u{feff}')
            .replace("\r\n", "\n")
            .replace('\r', "\n");
        if text.trim().is_empty() {
            return Err("No text in this file.".into());
        }
        Ok(SelectedText { name, text, digest })
    }
    pub(super) fn check_project_source(
        &self,
        source: &ProjectSource,
        folder: Option<&str>,
    ) -> Result<(), String> {
        if source.title.trim().is_empty()
            || source.title.chars().any(char::is_control)
            || source.title.chars().count() > 200
            || source.excerpt.text.trim().is_empty()
        {
            return Err("Give every selected excerpt a single-line name and nonempty text.".into());
        }
        self.check_selection(&source.binding, &source.excerpt)
            .map_err(|e| format!("{} · {e} Remove and reselect this excerpt.", source.title))?;
        if let Some(folder) = folder {
            let root = self
                .selections
                .lock()
                .map_err(|_| "Cannot check selections.")?
                .get(&source.binding.token)
                .ok_or("Select this file again.")?
                .root
                .clone();
            let root = fs::canonicalize(root).map_err(|_| "Select the source folder again.")?;
            let root = if root.is_file() {
                root.parent()
                    .ok_or("Select a folder below the drive root.")?
            } else {
                &root
            };
            let target =
                fs::canonicalize(folder).map_err(|_| "Choose an existing project folder.")?;
            if target.starts_with(root) || root.starts_with(&target) {
                return Err("Choose a separate project folder outside the source folder.".into());
            }
        }
        Ok(())
    }
    pub fn create_selected(
        &self,
        folder: String,
        title: String,
        question: String,
        sources: Vec<ProjectSource>,
    ) -> Result<Project, String> {
        if sources.is_empty() {
            return self.create(folder, title, question);
        }
        if title.trim().is_empty() || question.trim().is_empty() {
            return Err("Enter a project name and a root question.".into());
        }
        let mut doc = Document::new(title.trim().to_owned(), question);
        for source in sources {
            self.check_project_source(&source, Some(&folder))?;
            source.insert(&mut doc);
        }
        self.install(folder, doc)
    }
    pub(super) fn check_selection(
        &self,
        binding: &Binding,
        excerpt: &conversation::Excerpt,
    ) -> Result<(), String> {
        let selected = self.read_text_file(binding.token.clone())?;
        if binding.id != excerpt.id
            || binding.digest != selected.digest
            || excerpt.title != selected.name
            || selected.text.get(binding.start..binding.end) != Some(excerpt.text.as_str())
        {
            return Err(
                "A selected file changed. Remove it or inspect the current text before continuing."
                    .into(),
            );
        }
        let first = selected.text[..binding.start]
            .bytes()
            .filter(|b| *b == b'\n')
            .count()
            + 1;
        let last = first
            + excerpt
                .text
                .strip_suffix('\n')
                .unwrap_or(&excerpt.text)
                .bytes()
                .filter(|b| *b == b'\n')
                .count();
        if excerpt.locator != format!("Lines {first}–{last}") {
            return Err(
                "The selected line range is no longer valid. Choose the passage again.".into(),
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_checks_require_consent_and_do_not_export_the_picker_grant_or_path() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().join("app"));
        let folder = dir.path().join("private-dir");
        fs::create_dir(&folder).unwrap();
        let file = folder.join("runs.csv");
        let original = "L,Q\r\n80,1.05625";
        fs::write(&file, original).unwrap();
        let token = s
            .list_text_files(vec![file.to_str().unwrap().into()])
            .unwrap()
            .remove(0)
            .token
            .unwrap();
        let text = s.read_text_file(token.clone()).unwrap();
        let id = Uuid::new_v4().to_string();
        let excerpt = Uuid::new_v4().to_string();
        let input = json!({
            "id": id, "question": "Results?", "excerpts": [{
                "id": excerpt, "title": text.name, "text": text.text, "locator": "Lines 1–2"
            }]
        });
        let mut p = s
            .save_conversation(serde_json::from_value(input).unwrap())
            .unwrap();
        let mut item = outline::item("data", &text.name, "Data", &p.document.updated);
        item.summary.clone_from(&text.text);
        item.extra.insert("locator".into(), json!("Lines 1–2"));
        item.extra.insert(
            "excerptOrigin".into(),
            json!({"turnId":id, "excerptId":excerpt}),
        );
        p.document.items.push(item);
        let edit = || {
            serde_json::from_value(json!({
            "id": id, "revision": p.revision, "journalRevision": p.journal.revision,
            "document": p.document, "watch": [{
                "id": excerpt, "token": token, "digest": text.digest, "start": 0, "end": text.text.len()
            }]
        })).unwrap()
        };
        fs::write(&file, "L,Q\n80,1.06").unwrap();
        assert!(s.edit_conversation(edit()).is_err());
        assert_eq!(s.open(id.clone()).unwrap().document.items.len(), 1);
        fs::write(&file, original).unwrap();
        let kept = s.edit_conversation(edit()).unwrap();
        let content = serde_json::to_string(&kept.document).unwrap();
        assert!(!content.contains("private-dir") && !content.contains(&token));
        let version = &kept.document.items.last().unwrap().extra["versions"][0];
        assert_eq!(version["sha256"], text.digest);
        let alias = version["path"].as_str().unwrap().to_owned();
        assert!(alias.starts_with("attached/"));
        drop(s);
        let s = Storage::new(dir.path().join("app"));
        let check = |project: &str| {
            serde_json::to_value(
                s.check_inputs(project.to_owned(), vec![alias.clone()])
                    .unwrap(),
            )
            .unwrap()[0]
                .clone()
        };
        assert_eq!(check(&id)["sha256"], text.digest);
        assert!(s
            .set_attachment_check(id.clone(), "other".into(), alias.clone(), None)
            .is_err());
        let change = |path| s.set_attachment_check(id.clone(), "data".into(), alias.clone(), path);
        assert!(change(Some(folder.to_str().unwrap().into())).is_err());
        assert_eq!(check(&id)["sha256"], text.digest);
        change(None).unwrap();
        assert_eq!(check(&id)["state"], "unchecked");
        fs::write(&file, "L,Q\n80,1.06").unwrap();
        change(Some(file.to_str().unwrap().into())).unwrap();
        assert_eq!(check(&id)["state"], "present");
        assert_ne!(check(&id)["sha256"], text.digest);
        let reopened = s.open(id.clone()).unwrap();
        assert_eq!(reopened.revision, kept.revision);
        assert_eq!(serde_json::to_string(&reopened.document).unwrap(), content);
        fs::remove_file(&file).unwrap();
        assert_eq!(check(&id)["state"], "missing");
        let copy = dir.path().join("copy");
        fs::create_dir(&copy).unwrap();
        let other = s
            .create(copy.to_str().unwrap().into(), "Project".into(), "Q".into())
            .unwrap();
        assert_eq!(check(&other.location.id)["state"], "unchecked");
    }

    #[test]
    fn only_selected_utf8_can_be_sent_and_changes_require_another_review() {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().join("app"));
        let root = dir.path().join("research");
        fs::create_dir(&root).unwrap();
        for (name, data) in [
            ("paper.tex", "α\r\nβ"),
            ("private.md", "NOT SELECTED"),
            ("bad.csv", "x\0y"),
            ("file.pdf", "PDF"),
        ] {
            fs::write(root.join(name), data).unwrap()
        }
        fs::write(root.join("huge.md"), vec![b'a'; 500_001]).unwrap();
        let rows = s
            .list_text_files(vec![root.to_string_lossy().into()])
            .unwrap();
        assert_eq!(rows.len(), 5);
        let find = |name: &str| rows.iter().find(|row| row.name.ends_with(name)).unwrap();
        assert!(find("file.pdf").problem.as_ref().unwrap().contains("PDF"));
        assert!(find("huge.md").token.is_none());
        assert!(s
            .read_text_file(find("bad.csv").token.clone().unwrap())
            .is_err());
        let token = find("paper.tex").token.clone().unwrap();
        let text = s.read_text_file(token.clone()).unwrap();
        assert_eq!(text.text, "α\nβ");
        let e = conversation::Excerpt {
            id: Uuid::new_v4().to_string(),
            title: text.name,
            text: "β".into(),
            locator: "Lines 2–2".into(),
        };
        let check = Binding {
            id: e.id.clone(),
            token,
            digest: text.digest,
            start: 3,
            end: 5,
        };
        s.check_selection(&check, &e).unwrap();
        fs::write(root.join("paper.tex"), "γ\nβ").unwrap();
        assert!(s.check_selection(&check, &e).is_err());
        assert!(Storage::new(dir.path().join("app"))
            .read_text_file(check.token)
            .is_err());
    }

    #[test]
    fn assisted_approval_binds_model_files_and_explicit_retention() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::new(dir.path().join("app"));
        let input = dir.path().join("reference");
        let output = dir.path().join("project");
        fs::create_dir(&input).unwrap();
        fs::create_dir(&output).unwrap();
        let path = input.join("public.txt");
        fs::write(&path, "selected only for model").unwrap();
        fs::write(input.join("local.txt"), "LOCAL CONTENT").unwrap();
        let list = store
            .list_text_files(vec![input.to_string_lossy().into()])
            .unwrap();
        let file = |name: &str, include: bool, keep: bool| {
            let token = list
                .iter()
                .find(|r| r.name.ends_with(name))
                .unwrap()
                .token
                .clone()
                .unwrap();
            let read = store.read_text_file(token.clone()).unwrap();
            let id = Uuid::new_v4().to_string();
            serde_json::json!({"include":include,"keep":keep,"source":{"title":name,
                "excerpt":{"id":id,"title":read.name,"text":read.text,"locator":"Lines 1–1"},
                "binding":{"token":token,"id":id,"digest":read.digest,"start":0,"end":read.text.len()}}})
        };
        let brief = serde_json::json!({"title":"Test","question":"What changed?","constraints":"","contribution":"",
            "sources":[],"fileSources":[file("public.txt",true,false),file("local.txt",false,true)],"inherit":true});
        let prepare = || {
            let p = store
                .preview_draft(
                    serde_json::from_value(brief.clone()).unwrap(),
                    "Sim Initializer".into(),
                    "normal".into(),
                )
                .unwrap();
            let value = serde_json::to_value(p).unwrap();
            (
                value["id"].as_str().unwrap().to_owned(),
                value["text"].as_str().unwrap().to_owned(),
            )
        };
        let (stale, _) = prepare();
        store
            .set_role(
                String::new(),
                "initialization".into(),
                Some("local:32123:fixture".into()),
            )
            .unwrap();
        assert!(store.generate_draft(stale).is_err());
        store
            .set_role(String::new(), "initialization".into(), None)
            .unwrap();
        let (changed, _) = prepare();
        fs::write(&path, "edited").unwrap();
        assert!(store.generate_draft(changed.clone()).is_err());
        fs::write(&path, "selected only for model").unwrap();
        assert!(store.generate_draft(changed).is_err());
        let (id, request) = prepare();
        assert!(
            !request.contains("LOCAL CONTENT")
                && !request.contains("local.txt")
                && !request.contains("binding")
        );
        assert!(request.contains("selected only for model"));
        let mut outline = store.generate_draft(id.clone()).unwrap();
        assert!(store
            .approve_draft(id.clone(), output.to_string_lossy().into(), outline.clone())
            .is_err());
        outline.sections[0].source_ids.clear();
        let result = store
            .approve_draft(id, output.to_string_lossy().into(), outline)
            .unwrap();
        let text = serde_json::to_string(&result.document).unwrap();
        assert!(text.contains("LOCAL CONTENT") && !text.contains("selected only for model"));
    }

    #[test]
    fn canonical_offsets_bind_duplicate_rows_and_unicode_to_the_reviewed_lines() {
        let dir = tempfile::tempdir().unwrap();
        let s = Storage::new(dir.path().join("app"));
        let path = dir.path().join("points.csv");
        fs::write(&path, "\u{feff}name,Q\r\nα,1.06000\r\nα,1.06000\r\n").unwrap();
        let token = s
            .list_text_files(vec![path.to_string_lossy().into()])
            .unwrap()
            .remove(0)
            .token
            .unwrap();
        let file = s.read_text_file(token.clone()).unwrap();
        let mut e = conversation::Excerpt {
            id: Uuid::new_v4().to_string(),
            title: file.name,
            text: "α,1.06000".into(),
            locator: "Lines 3–3".into(),
        };
        let start = file.text.rfind(&e.text).unwrap();
        let mut check = Binding {
            id: e.id.clone(),
            token,
            digest: file.digest,
            start,
            end: start + e.text.len(),
        };
        s.check_selection(&check, &e).unwrap();
        e.locator = "Lines 2–2".into();
        assert!(s.check_selection(&check, &e).is_err());
        check.start += 1;
        assert!(s.check_selection(&check, &e).is_err());
        check.end = usize::MAX;
        assert!(s.check_selection(&check, &e).is_err());
    }
}
