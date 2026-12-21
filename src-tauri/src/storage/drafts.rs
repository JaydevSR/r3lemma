//! A brief and its alternatives live only for the creation dialog. A preview
//! token authorizes one request. A successful reply authorizes one installation.
use super::outline::{self, Excerpt, Outline};
use super::{Project, ProjectSource, Storage, Uuid};
use crate::providers;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, MutexGuard,
};

const SKILL: &str = include_str!("../../../skills/initialize-research-project/SKILL.md");
const SIM: &str = "Sim Initializer";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Brief {
    title: String,
    question: String,
    contribution: String,
    constraints: String,
    sources: Vec<Excerpt>,
    #[serde(default, skip_serializing, rename = "textSources")]
    text_sources: Vec<TextChoice>,
    #[serde(default, skip_serializing, rename = "fileSources")]
    file_sources: Vec<FileChoice>,
    #[serde(default, skip_serializing)]
    inherit: bool,
}

// These fields are kept only in the native creation session. Only the
// explicit, validated text projection below can enter the model's brief.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TextChoice {
    source: Excerpt,
    include: bool,
    keep: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileChoice {
    source: ProjectSource,
    include: bool,
    keep: bool,
}

impl FileChoice {
    fn material(&self) -> Excerpt {
        Excerpt {
            id: self.source.excerpt.id.clone(),
            title: self.source.title.trim().into(),
            text: self.source.excerpt.text.clone(),
            kind: "Note".into(),
            locator: Some(self.source.locator()),
        }
    }
}

struct ApprovedSources {
    available: Vec<Excerpt>,
    keep_text: Vec<String>,
    files: Vec<FileChoice>,
}

fn check_files(store: &Storage, files: &[FileChoice], folder: Option<&str>) -> Result<(), String> {
    for file in files {
        store.check_project_source(&file.source, folder)?;
    }
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct DraftFailure {
    launched: bool,
    message: String,
}

impl From<String> for DraftFailure {
    fn from(message: String) -> Self {
        Self {
            launched: false,
            message,
        }
    }
}
impl From<&str> for DraftFailure {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

#[derive(Clone, Serialize)]
pub struct DraftPreview {
    id: String,
    model: String,
    text: String,
}

struct Prepared {
    preview: DraftPreview,
    scenario: String,
    brief: Brief,
    account: Option<String>,
    manual_count: usize,
}

#[derive(Default)]
pub(super) struct Session {
    prepared: Option<Prepared>,
    running: Option<(String, Arc<AtomicBool>)>,
    sources: HashMap<String, ApprovedSources>,
}

fn schema() -> Value {
    let text = json!({"type":"string"});
    let task = providers::object(json!({"id":text,"title":text,"details":text}));
    let section = providers::object(json!({
        "id":text, "parentId":{"type":["string","null"]}, "title":text, "purpose":text,
        "hypothesis":text, "question":text,
        "sourceIds":{"type":"array","items":text},
        "tasks":{"type":"array","items":task}
    }));
    providers::object(json!({"sections":{"type":"array","items":section}}))
}

fn validate(brief: &Brief) -> Result<(), String> {
    if brief.title.trim().is_empty() || brief.question.trim().is_empty() {
        return Err("Enter a project name and a research question.".into());
    }
    outline::source_index(&brief.sources)?;
    Ok(())
}

impl Storage {
    fn session(&self) -> Result<MutexGuard<'_, Session>, String> {
        self.drafts
            .lock()
            .map_err(|_| "Cannot access the project draft.".into())
    }

    pub(super) fn generating(&self) -> Result<bool, String> {
        Ok(self.session()?.running.is_some())
    }

    fn draft_destination(&self, brief: &Brief, model: &str) -> Result<Option<String>, String> {
        let defaults = self.roles("")?;
        if brief.inherit && defaults.pick("initialization", SIM).0 != model {
            return Err(
                "The initialization default changed. Choose a destination and preview again."
                    .into(),
            );
        }
        if model != SIM {
            providers::conversation_model(model, &self.provider_list()?)?;
        }
        Ok(defaults.model_session(model).map(str::to_owned))
    }

    pub fn preview_draft(
        &self,
        mut brief: Brief,
        model: String,
        scenario: String,
    ) -> Result<DraftPreview, String> {
        validate(&brief)?;
        let manual_count = brief.sources.len();
        brief.file_sources.retain(|f| f.keep || f.include);
        check_files(self, &brief.file_sources, None)?;
        let mut ids: std::collections::HashSet<_> =
            brief.sources.iter().map(|s| s.id.clone()).collect();
        // Build the provider projection from explicit choices. Never serialize
        // locally retained notes, even in the preview or simulator.
        brief.text_sources.retain(|s| s.keep || s.include);
        for choice in &brief.text_sources {
            outline::source_index(std::slice::from_ref(&choice.source))?;
            if !ids.insert(choice.source.id.clone()) {
                return Err("Select each excerpt only once.".into());
            }
            if choice.include {
                brief.sources.push(choice.source.clone());
            }
        }
        for choice in &brief.file_sources {
            if !ids.insert(choice.source.excerpt.id.clone()) {
                return Err("Select each file excerpt only once.".into());
            }
            if choice.include {
                brief.sources.push(choice.material())
            }
        }
        let account = self.draft_destination(&brief, &model)?;
        if model == SIM {
            if !matches!(
                scenario.as_str(),
                "normal" | "delayed" | "cycle" | "missing"
            ) {
                return Err("Choose a supported simulation.".into());
            }
        } else {
            if scenario != "normal" {
                return Err("Select a normal response for this provider.".into());
            }
        }
        let text = format!(
            "{}\n\n## Research brief\n{}",
            SKILL.trim(),
            serde_json::to_string_pretty(&brief).map_err(|e| e.to_string())?
        );
        if text.len() > 500_000 {
            return Err("The request exceeds 500 KB. Select shorter excerpts.".into());
        }
        let preview = DraftPreview {
            id: Uuid::new_v4().to_string(),
            model,
            text,
        };
        let mut session = self.session()?;
        if session.running.is_some() {
            return Err("Wait for generation to finish or cancel it.".into());
        }
        session.prepared = Some(Prepared {
            preview: preview.clone(),
            scenario,
            brief,
            account,
            manual_count,
        });
        Ok(preview)
    }

    pub fn generate_draft(&self, id: String) -> Result<Outline, DraftFailure> {
        let cancel = Arc::new(AtomicBool::new(false));
        let prepared = {
            let active = self
                .active
                .lock()
                .map_err(|_| "Cannot check active work.")?;
            if active.is_some() {
                return Err("Wait for the current run to finish or stop it first.".into());
            }
            let mut session = self.session()?;
            let request = session
                .prepared
                .take_if(|p| p.preview.id == id)
                .ok_or("Preview the current brief before generating a draft.")?;
            session.running = Some((id.clone(), cancel.clone()));
            request
        };
        // Never hold a storage lock while a CLI or local server is working.
        let mut launched = false;
        let result = (|| -> Result<Outline, String> {
            check_files(self, &prepared.brief.file_sources, None)?;
            if self.draft_destination(&prepared.brief, &prepared.preview.model)? != prepared.account
            {
                return Err("The account changed. Review the initialization request again.".into());
            }
            if cancel.load(Ordering::Acquire) {
                return Err("Generation canceled.".into());
            }
            launched = true;
            let outline = prepared.generate(&cancel)?;
            check_files(self, &prepared.brief.file_sources, None)?;
            Ok(outline)
        })();
        let mut session = self.session()?;
        session.running = None;
        if cancel.load(Ordering::Acquire) {
            return Err(DraftFailure {
                launched,
                message: "Generation canceled. Your brief was kept.".into(),
            });
        }
        let outline = result.map_err(|message| DraftFailure { launched, message })?;
        let files = prepared.brief.file_sources;
        let mut available = prepared.brief.sources;
        available.truncate(prepared.manual_count);
        let mut keep_text = Vec::new();
        for choice in prepared.brief.text_sources.into_iter().filter(|s| s.keep) {
            keep_text.push(choice.source.id.clone());
            available.push(choice.source);
        }
        available.extend(files.iter().filter(|f| f.keep).map(FileChoice::material));
        session.sources.insert(
            id,
            ApprovedSources {
                available,
                keep_text,
                files,
            },
        );
        Ok(outline)
    }

    pub fn discard_draft(&self, id: &str) -> Result<(), String> {
        let mut session = self.session()?;
        session.prepared.take_if(|p| p.preview.id == id);
        if let Some((_, cancel)) = session
            .running
            .as_ref()
            .filter(|(current, _)| current == id)
        {
            cancel.store(true, Ordering::Release);
        }
        session.sources.remove(id);
        Ok(())
    }

    pub fn approve_draft(
        &self,
        id: String,
        folder: String,
        mut outline: Outline,
    ) -> Result<Project, String> {
        let mut session = self.session()?;
        let sources = session
            .sources
            .get(&id)
            .ok_or("This draft was already approved or discarded.")?;
        check_files(self, &sources.files, Some(&folder))?;
        // An explicitly kept passage belongs to the project even when the
        // proposal did not cite it. The review shows this root fallback.
        for id in &sources.keep_text {
            if !outline.sections.iter().any(|s| s.source_ids.contains(id)) {
                if let Some(root) = outline.sections.iter_mut().find(|s| s.parent_id.is_none()) {
                    root.source_ids.push(id.clone());
                }
            }
        }
        let mut document = outline::document(&outline, &sources.available)?;
        for file in sources.files.iter().filter(|file| file.keep) {
            // Files selected for retention remain notes even when the
            // proposed outline never used them. Unlinked notes go to root.
            if !outline
                .sections
                .iter()
                .any(|s| s.source_ids.contains(&file.source.excerpt.id))
            {
                file.source.insert(&mut document);
            }
        }
        document.validate()?;
        let project = self.install(folder, document)?;
        // The alternatives belong to this same creation session.
        session.sources.clear();
        Ok(project)
    }
}

impl Prepared {
    fn generate(&self, cancel: &AtomicBool) -> Result<Outline, String> {
        let request = &self.preview;
        let reply = if request.model == SIM {
            simulate(&request.text, &self.scenario, cancel)?
        } else {
            providers::request(&request.model, &request.text, &schema(), cancel)?
        };
        // Only the researcher can add instructions in the editable draft.
        let mut outline: Outline = serde_json::from_value(reply).map_err(|_| {
            "The provider returned an unsupported project outline. Review the brief and retry."
        })?;
        for section in &mut outline.sections {
            if !section.comment.is_empty() || section.tasks.iter().any(|t| !t.comment.is_empty()) {
                return Err("A generated draft cannot supply researcher comments.".into());
            }
            if section.parent_id.is_none() {
                section.title.clone_from(&self.brief.title);
                section.purpose.clone_from(&self.brief.question);
            }
        }
        outline::document(&outline, &self.brief.sources)?;
        Ok(outline)
    }
}

// This responder has only the displayed request. It cannot inspect project
// records, omitted sources, a prior version of the draft or the target folder.
fn simulate(prompt: &str, scenario: &str, cancel: &AtomicBool) -> Result<Value, String> {
    for _ in 0..if scenario == "delayed" { 160 } else { 6 } {
        if cancel.load(Ordering::Acquire) {
            return Err("Generation canceled.".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let (_, input) = prompt
        .split_once("\n## Research brief\n")
        .ok_or("Missing research brief.")?;
    let brief: Brief = serde_json::from_str(input).map_err(|_| "Invalid research brief.")?;
    let ids: Vec<_> = brief.sources.iter().map(|s| &s.id).collect();
    let mut sections = vec![json!({
        "id":"root", "parentId":null, "title":brief.title, "purpose":brief.question,
        "hypothesis":"", "question":"", "sourceIds":[], "tasks":[]
    })];
    let material = input.to_lowercase();
    let paired = !ids.is_empty()
        && (material.contains("size") || material.contains("l ="))
        && (material.contains("time step")
            || material.contains("timestep")
            || material.contains("h =")
            || material.contains("paired"));
    if paired {
        sections.push(json!({
            "id":"observations","parentId":"root","title":"Paired observations",
            "purpose":"Check whether size and time step changed together and what the pairs can establish.",
            "hypothesis":"Size and time step changed together in these observations.",
            "question":"Can the existing observations distinguish their effects?",
            "sourceIds":ids,"tasks":[]
        }));
        sections.push(json!({
            "id":"comparison","parentId":"root","title":"Independent comparison",
            "purpose":"Separate the effect of size from the effect of the time step.",
            "hypothesis":"","question":"What changes when only the size varies?",
            "sourceIds":[], "tasks":[{"id":"compare","title":"Compare two sizes at a fixed time step",
            "details":"Propose a matched pair and specify which other inputs must stay fixed."}]
        }));
    } else {
        sections[0]["sourceIds"] = json!(ids);
        sections[0]["question"] = json!("What evidence would answer the research question?");
        sections[0]["tasks"] = json!([{"id":"assess","title":"Identify the simplest useful test","details":brief.contribution}]);
    }
    match scenario {
        "cycle" => {
            let mut invalid = sections[0].clone();
            invalid["id"] = json!("loop");
            invalid["parentId"] = json!("loop");
            invalid["tasks"] = json!([]);
            sections.push(invalid);
        }
        "missing" => sections[0]["sourceIds"] = json!(["unknown-source"]),
        _ => {}
    }
    Ok(json!({"sections":sections}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn preview(store: &Storage, scenario: &str) -> DraftPreview {
        let brief = Brief {
            title: "Test outline".into(),
            question: "Can one comparison answer the question?".into(),
            contribution: String::new(),
            constraints: String::new(),
            sources: vec![],
            text_sources: vec![],
            file_sources: vec![],
            inherit: false,
        };
        store
            .preview_draft(brief, SIM.into(), scenario.into())
            .unwrap()
    }

    #[test]
    fn previews_are_single_use_and_a_failed_install_keeps_approval_available() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().join("registry"));
        let outdated = preview(&store, "normal");
        assert!(
            !outdated.text.contains('\r'),
            "Use LF in the bundled instructions"
        );
        let approved = preview(&store, "normal");
        assert!(store.generate_draft(outdated.id).is_err());
        let id = approved.id;
        let mut draft = store.generate_draft(id.clone()).unwrap();
        assert!(store.generate_draft(id.clone()).is_err());
        draft.sections[0].title = "Edited title".into();
        let folder = tmp.path().join("new");
        let approve =
            || store.approve_draft(id.clone(), folder.to_string_lossy().into(), draft.clone());
        assert!(approve().is_err());
        assert!(store.list().unwrap().is_empty());
        std::fs::create_dir(&folder).unwrap();
        let results = std::thread::scope(|s| {
            let first = s.spawn(approve);
            let second = s.spawn(approve);
            [first.join().unwrap(), second.join().unwrap()]
        });
        assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
        assert_eq!(store.list().unwrap()[0].title, "Edited title");
        assert!(store
            .approve_draft(id, tmp.path().to_string_lossy().into(), draft)
            .is_err());
        assert_eq!(store.list().unwrap().len(), 1);
    }

    #[test]
    fn typed_passages_obey_separate_request_and_install_choices() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().join("registry"));
        let passage = |id: &str, include: bool, keep: bool| {
            json!({
                "source": {"id":id, "kind":"Reference", "title":id, "text":format!("excerpt-{id}")},
                "include":include, "keep":keep
            })
        };
        let value = json!({"title":"Study", "question":"What changed?", "constraints":"",
        "contribution":"", "sources":[], "textSources":[
          passage("local",false,true), passage("sent",true,false),
          passage("both",true,true), passage("neither",false,false)
        ]});
        let p = store
            .preview_draft(
                serde_json::from_value(value.clone()).unwrap(),
                SIM.into(),
                "normal".into(),
            )
            .unwrap();
        let request = p.text.split_once("## Research brief\n").unwrap().1;
        for excluded in [
            "excerpt-local",
            "excerpt-neither",
            "textSources",
            "keep",
            "include",
        ] {
            assert!(!request.contains(excluded));
        }
        assert!(request.contains("excerpt-sent") && request.contains("excerpt-both"));
        let mut proposal = store.generate_draft(p.id.clone()).unwrap();
        let target = tmp.path().join("output");
        std::fs::create_dir(&target).unwrap();
        let folder = target.to_string_lossy().to_string();
        proposal.sections[0].source_ids.push("sent".into());
        assert!(store
            .approve_draft(p.id.clone(), folder.clone(), proposal.clone())
            .is_err());
        assert!(store.list().unwrap().is_empty());
        for section in &mut proposal.sections {
            section.source_ids.clear();
        }
        let project = store.approve_draft(p.id, folder, proposal).unwrap();
        let data = serde_json::to_string(&project.document).unwrap();
        assert!(data.contains("excerpt-local") && data.contains("excerpt-both"));
        assert!(!data.contains("excerpt-sent") && !data.contains("excerpt-neither"));
        assert_eq!(
            project
                .document
                .links
                .iter()
                .filter(|l| l.label == "Cites")
                .count(),
            2
        );
        let mut duplicate = value;
        duplicate["textSources"][0]["source"]["id"] = json!("sent");
        assert!(store
            .preview_draft(
                serde_json::from_value(duplicate).unwrap(),
                SIM.into(),
                "normal".into()
            )
            .is_err());
    }

    #[test]
    fn cancelled_generation_loses_its_token_and_cannot_create_a_project() {
        let tmp = tempdir().unwrap();
        let store = Storage::new(tmp.path().join("registry"));
        let id = preview(&store, "delayed").id;
        std::thread::scope(|s| {
            let generation = s.spawn(|| store.generate_draft(id.clone()));
            let start = std::time::Instant::now();
            while !store.generating().unwrap() {
                assert!(start.elapsed().as_secs() < 5);
                std::thread::yield_now();
            }
            store.discard_draft(&id).unwrap();
            assert!(generation.join().unwrap().is_err());
        });
        assert!(!store.generating().unwrap());
        assert!(store.generate_draft(id).is_err());
        assert!(store.session().unwrap().sources.is_empty());
        assert!(store.list().unwrap().is_empty());
    }
}
