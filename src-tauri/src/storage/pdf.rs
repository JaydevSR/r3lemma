//! One deliberate selection grants temporary read access to a single PDF.
//! This store is never serialized or used by the text file picker.
use super::conversation::Excerpt;
use super::*;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::time::{Duration, Instant};

const SIZE: u64 = 12 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(15 * 60);
const EXPIRED: &str = "PDF access expired. Select the file again.";
pub(super) struct Grant {
    path: PathBuf,
    digest: String,
    opened: Instant,
    scope: Scope,
}
enum Scope {
    Reader(Option<Page>),
    Passage(Box<Attachment>),
}
pub(super) type Grants = HashMap<String, Grant>;

// The packaged parser supplies one visible page at a time. Text and offsets
// are checked against this exact page, never searched by quote in the PDF.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Page {
    page: usize,
    count: usize,
    label: Option<String>,
    text: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PassageReview {
    page: usize,
    start: usize,
    end: usize,
    original: String,
    title: String,
    label: String,
    detail: String,
    text: String,
    uncertain: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct PassageBinding {
    pub(super) id: String,
    token: String,
    page: usize,
    start: usize,
    end: usize,
    digest: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Attachment {
    binding: PassageBinding,
    excerpt: Excerpt,
}

impl Page {
    fn reviewed(&self, choice: PassageReview) -> Result<Attachment, String> {
        let PassageReview {
            page,
            start,
            end,
            original,
            title,
            label,
            detail,
            text,
            uncertain,
        } = choice;
        if self.page != page
            || self.text.get(start..end) != Some(&original)
            || original.trim().is_empty()
        {
            return Err("Select the passage again on the displayed PDF page.".into());
        }
        let plain = |value: &str| {
            !value.chars().any(char::is_control) && !Path::new(value.trim()).is_absolute()
        };
        if title.trim().is_empty()
            || title.len() > 500
            || !plain(&title)
            || title.contains(['/', '\\'])
            || label.len() > 400
            || !plain(&label)
            || detail.len() > 900
            || !plain(&detail)
            || text.trim().is_empty()
            || text.len() > 500_000
        {
            return Err(
                "Check the PDF name, label, locator and passage. Use a short title without a path."
                    .into(),
            );
        }
        let mut locator = format!("PDF · Physical page {page}");
        let label = label.trim();
        if !label.is_empty() {
            if label == self.label.as_deref().unwrap_or_default() {
                locator.push_str(&format!(" · Printed label {label}"));
            } else {
                locator.push_str(&format!(" · Corrected label {label}"));
            }
        }
        if !detail.trim().is_empty() {
            locator.push_str(&format!(" · {}", detail.trim()))
        }
        locator.push_str(if text != original {
            " · Edited transcription · Unverified"
        } else if uncertain {
            " · Uncertain extraction · Unverified"
        } else {
            " · Reviewed extraction"
        });
        let id = Uuid::new_v4().to_string();
        Ok(Attachment {
            binding: PassageBinding {
                id: id.clone(),
                page,
                start,
                end,
                token: Uuid::new_v4().to_string(),
                digest: String::new(),
            },
            excerpt: Excerpt {
                id,
                title: title.trim().into(),
                locator,
                text,
            },
        })
    }
}

#[derive(Serialize, Debug)]
pub struct SelectedPdf {
    token: String,
    name: String,
    digest: String,
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    let info = selections::regular(path)?;
    if !info.is_file()
        || !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
    {
        return Err("Choose one regular PDF file.".into());
    }
    if info.len() > SIZE {
        return Err("PDF exceeds 12 MiB. Paste a passage instead.".into());
    }
    let mut bytes = Vec::new();
    backup::regular_file(path)
        .map_err(|_| "Cannot read a linked or inaccessible PDF.")?
        .take(SIZE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read the selected PDF.")?;
    if bytes.len() as u64 > SIZE || !bytes.starts_with(b"%PDF-") {
        return Err("Invalid or oversized PDF. Paste a passage instead.".into());
    }
    Ok(bytes)
}
impl Storage {
    fn grants(&self) -> Result<std::sync::MutexGuard<'_, Grants>, String> {
        let mut grants = self.pdfs.lock().map_err(|_| EXPIRED)?;
        grants.retain(|_, g| g.opened.elapsed() < TTL);
        Ok(grants)
    }
    pub fn select_pdf(&self, path: String) -> Result<SelectedPdf, String> {
        let path = PathBuf::from(path);
        let digest = backup::checksum(&read(&path)?);
        let name = path
            .file_name()
            .ok_or("Select a PDF file.")?
            .to_string_lossy()
            .to_string();
        let token = Uuid::new_v4().to_string();
        let mut grants = self.grants()?;
        if grants.len() >= 32 {
            return Err(
                "Too many active PDF selections. Close a reader or let access expire.".into(),
            );
        }
        grants.insert(
            token.clone(),
            Grant {
                path,
                digest: digest.clone(),
                opened: Instant::now(),
                scope: Scope::Reader(None),
            },
        );
        Ok(SelectedPdf {
            token,
            name,
            digest,
        })
    }
    pub fn read_pdf(&self, token: &str) -> Result<Vec<u8>, String> {
        let (path, digest) = {
            let grants = self.grants()?;
            let grant = grants.get(token).ok_or(EXPIRED)?;
            if !matches!(grant.scope, Scope::Reader(_)) {
                return Err(EXPIRED.into());
            }
            (grant.path.clone(), grant.digest.clone())
        };
        let bytes = read(&path)?;
        if backup::checksum(&bytes) != digest {
            self.close_pdf(token)?;
            return Err("The PDF changed. Select the current file again.".into());
        }
        if !self.grants()?.contains_key(token) {
            return Err(EXPIRED.into());
        }
        Ok(bytes)
    }
    pub fn display_pdf_page(&self, token: &str, page: Page) -> Result<(), String> {
        if page.page == 0
            || page.page > page.count
            || page.count > 200
            || page.text.encode_utf16().count() > 100_000
            || page
                .label
                .as_ref()
                .is_some_and(|s| s.len() > 400 || s.chars().any(char::is_control))
        {
            return Err("The PDF page or extracted text exceeds the reader limits.".into());
        }
        let mut grants = self.grants()?;
        let Some(Grant {
            scope: Scope::Reader(last),
            ..
        }) = grants.get_mut(token)
        else {
            return Err(EXPIRED.into());
        };
        *last = Some(page);
        Ok(())
    }
    pub fn attach_pdf_passage(
        &self,
        token: &str,
        choice: PassageReview,
    ) -> Result<Attachment, String> {
        self.read_pdf(token)?;
        let mut grants = self.grants()?;
        let grant = grants.get_mut(token).ok_or(EXPIRED)?;
        let Scope::Reader(Some(page)) = &grant.scope else {
            return Err(EXPIRED.into());
        };
        let mut attachment = page.reviewed(choice)?;
        attachment.binding.digest.clone_from(&grant.digest);
        // Consume full-document access. Drop the page, retain only the chosen
        // excerpt and a check-only capability with the original expiry time.
        grant.scope = Scope::Passage(Box::new(attachment.clone()));
        let moved = grants.remove(token).ok_or(EXPIRED)?;
        grants.insert(attachment.binding.token.clone(), moved);
        Ok(attachment)
    }
    pub fn check_pdf_passage(
        &self,
        binding: &PassageBinding,
        excerpt: &Excerpt,
    ) -> Result<(), String> {
        let path = {
            let grants = self.grants()?;
            let grant = grants.get(&binding.token).ok_or(EXPIRED)?;
            let Scope::Passage(saved) = &grant.scope else {
                return Err(EXPIRED.into());
            };
            if &saved.binding != binding
                || &saved.excerpt != excerpt
                || binding.digest != grant.digest
            {
                return Err(
                    "The PDF passage or page changed. Select it again or use a manual excerpt."
                        .into(),
                );
            }
            grant.path.clone()
        };
        let bytes = read(&path)
            .map_err(|_| "The PDF is unavailable. Select it again or use a manual excerpt.")?;
        if backup::checksum(&bytes) != binding.digest {
            self.close_pdf(&binding.token)?;
            return Err("The PDF changed. Select it again or use a manual excerpt.".into());
        }
        if !self.grants()?.contains_key(&binding.token) {
            return Err(EXPIRED.into());
        }
        Ok(())
    }
    pub fn close_pdf(&self, token: &str) -> Result<(), String> {
        self.grants()?.remove(token);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn attachment_consumes_the_reader_and_checks_the_same_page_excerpt_and_file() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::new(dir.path().join("registry"));
        let path = dir.path().join("paper.pdf");
        fs::write(&path, b"%PDF-1.6 original").unwrap();
        let grant = store.select_pdf(path.to_string_lossy().into()).unwrap();
        let excerpt = "Repeat.";
        let page = "Ω Repeat. Repeat. HIDDEN RIGHT COLUMN";
        let start = page.rfind(excerpt).unwrap();
        store
            .display_pdf_page(
                &grant.token,
                Page {
                    page: 1,
                    count: 3,
                    label: Some("iv".into()),
                    text: page.into(),
                },
            )
            .unwrap();
        let choice = |page, start| PassageReview {
            page,
            start,
            end: start + excerpt.len(),
            label: "iv".into(),
            original: excerpt.into(),
            title: "Article".into(),
            detail: "Column one".into(),
            text: excerpt.into(),
            uncertain: false,
        };
        let revoked = store.select_pdf(path.to_string_lossy().into()).unwrap();
        store
            .display_pdf_page(
                &revoked.token,
                Page {
                    page: 1,
                    count: 3,
                    label: Some("iv".into()),
                    text: page.into(),
                },
            )
            .unwrap();
        let revoked = store
            .attach_pdf_passage(&revoked.token, choice(1, start))
            .unwrap();
        store.close_pdf(&revoked.binding.token).unwrap();
        assert!(store
            .check_pdf_passage(&revoked.binding, &revoked.excerpt)
            .is_err());
        assert!(store
            .attach_pdf_passage(&grant.token, choice(2, start))
            .is_err());
        assert!(store
            .attach_pdf_passage(&grant.token, choice(1, start + 1))
            .is_err());
        let attachment = store
            .attach_pdf_passage(&grant.token, choice(1, start))
            .unwrap();
        assert_eq!(attachment.binding.start, start);
        assert!(store.read_pdf(&grant.token).is_err());
        assert!(store.read_pdf(&attachment.binding.token).is_err());
        let request = || {
            serde_json::from_value(serde_json::json!({"model":"Sim Analyst","pdfs":[attachment.binding],
            "input":{"id":Uuid::new_v4().to_string(),"question":"Explain.","excerpts":[attachment.excerpt]}})).unwrap()
        };
        let input: ChatRequest = request();
        let expected = serde_json::to_value(store.preview_turn(request()).unwrap()).unwrap();
        let message = expected["text"].as_str().unwrap();
        assert!(message
            .contains("Physical page 1 · Printed label iv · Column one · Reviewed extraction"));
        assert!(
            !message.contains("HIDDEN")
                && !message.contains(&attachment.binding.token)
                && !message.contains(&grant.digest)
        );
        let mut wrong = attachment.binding.clone();
        wrong.page += 1;
        assert!(store
            .check_pdf_passage(&wrong, &attachment.excerpt)
            .is_err());
        let mut edited = attachment.excerpt.clone();
        edited.text += " changed";
        assert!(store
            .check_pdf_passage(&attachment.binding, &edited)
            .is_err());
        let preview = serde_json::to_value(
            store
                .preview_turn(
                    serde_json::from_value(serde_json::to_value(&input).unwrap()).unwrap(),
                )
                .unwrap(),
        )
        .unwrap();
        fs::write(&path, b"%PDF-1.6 replacement").unwrap();
        assert!(store
            .send_turn(input, preview["digest"].as_str().unwrap().into())
            .is_err());
        assert!(store.list().unwrap().is_empty());
        assert!(store
            .check_pdf_passage(&attachment.binding, &attachment.excerpt)
            .is_err());
    }

    #[test]
    fn only_a_current_explicit_pdf_is_readable() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::new(dir.path().join("registry"));
        let path = dir.path().join("paper.pdf");
        let select = || store.select_pdf(path.to_string_lossy().into());
        fs::write(&path, "plain text").unwrap();
        assert!(select().is_err());
        fs::write(&path, b"%PDF-1.6 original").unwrap();
        let grant = select().unwrap();
        assert_eq!(store.read_pdf(&grant.token).unwrap(), b"%PDF-1.6 original");
        fs::write(&path, b"%PDF-1.6 changed").unwrap();
        assert!(store.read_pdf(&grant.token).is_err());
        let next = select().unwrap();
        store.close_pdf(&next.token).unwrap();
        assert!(store.read_pdf(&next.token).is_err());
        let next = select().unwrap();
        store.grants().unwrap().get_mut(&next.token).unwrap().opened -= TTL;
        assert!(store.read_pdf(&next.token).is_err());
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(SIZE + 1)
            .unwrap();
        assert!(select().is_err());
        assert!(store.list().unwrap().is_empty());
    }
}
