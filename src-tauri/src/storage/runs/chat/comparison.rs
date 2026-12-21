//! An independent comparison has two ordinary, durable conversation turns.
//! Only the link survives a restart. Requests, grants and single-use approvals
//! for the next launch live in memory and never enter saved work or backups.
use super::*;

const EXPIRED: &str = "This approval is no longer available. Start a new comparison.";
const CHANGED: &str = "The project or discussion changed. Start a new comparison.";
const FINISH: &str =
    "The first answer must finish and be saved before reviewing the second request.";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Link {
    first_run: String,
    second_model: String,
}

impl Link {
    pub(super) fn valid(&self, run: &Run, turn: &Turn, previous: &[Turn], history: &[Run]) -> bool {
        if turn.runs.len() != 1 || !providers::valid_conversation_model(&self.second_model) {
            return false;
        }
        if self.first_run == run.id {
            return true;
        }
        // The second turn must immediately follow its completed partner. This
        // also rules out duplicate partners, retries and cross-thread links.
        let Some(prior) = previous.last() else {
            return false;
        };
        let Some(first) = history.iter().find(|r| r.id == self.first_run) else {
            return false;
        };
        let (Some(a), Some(b)) = (&first.chat, &run.chat) else {
            return false;
        };
        prior.thread_id == turn.thread_id
            && prior.runs == std::slice::from_ref(&first.id)
            && first.state == "Completed"
            && a.comparison.as_ref() == Some(self)
            && run.settings.model == self.second_model
            && prior.question == turn.question
            && prior.excerpts == turn.excerpts
            && a.history == b.history
            && a.omissions == b.omissions
            && a.guidance == b.guidance
            && a.materials == b.materials
            && first
                .attempts
                .first()
                .zip(run.attempts.first())
                .is_some_and(|(x, y)| {
                    x.request.text == y.request.text && x.request.item_id == y.request.item_id
                })
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparisonPreview {
    pub(super) comparison_id: String,
    pub(super) approval: String,
    pub(super) preview: ChatPreview,
    first_model: String,
    second_model: String,
    second_limit: usize,
}

// One modal can own a comparison at a time. The first launch consumes its
// approval. While it runs there is no token that can authorize the second.
pub(in crate::storage) struct Comparison {
    id: String,
    request: ChatRequest,
    second_model: String,
    digests: [String; 2],
    limits: [usize; 2],
    revisions: Option<(i64, u64)>,
    first_run: Option<String>,
    approval: Option<String>,
}

fn revisions(project: Option<&Project>) -> Option<(i64, u64)> {
    project.map(|p| (p.revision, p.journal.revision))
}

fn second_preview(
    store: &Storage,
    request: &ChatRequest,
    model: &str,
    first: &ChatPreview,
) -> Result<ChatPreview, String> {
    let destination = request
        .destination(store, model, false)
        .map_err(|e| format!("Second destination · {e}"))?;
    if first.text.len() > destination.limit {
        return Err(format!("The second destination allows {} bytes. The reviewed request needs {} bytes, including earlier exchanges. Choose a larger destination or review a shorter selection in a new comparison.", destination.limit, first.text.len()));
    }
    // Retarget the exact, freshly revalidated selection. A second history
    // search could drop an older exchange or reintroduce an omitted one.
    let digest = backup::checksum(
        json!([INSTRUCTION, "comparison.B", &first.digest, &destination])
            .to_string()
            .as_bytes(),
    );
    Ok(ChatPreview {
        digest,
        settings: destination.settings,
        session: destination.session,
        limit: destination.limit,
        ..first.clone()
    })
}

impl Comparison {
    fn review(&mut self, preview: ChatPreview) -> ComparisonPreview {
        let approval = uid();
        self.approval = Some(approval.clone());
        ComparisonPreview {
            comparison_id: self.id.clone(),
            approval,
            preview,
            first_model: self.request.model.clone(),
            second_model: self.second_model.clone(),
            second_limit: self.limits[1],
        }
    }

    fn project_id(&self) -> &str {
        self.request
            .input
            .project_id
            .as_deref()
            .unwrap_or(&self.request.input.id)
    }

    fn current(
        &self,
        store: &Storage,
        project: Option<&Project>,
        history: &[Run],
    ) -> Result<ChatPreview, String> {
        let input = &self.request.input;
        let first = if let Some(id) = &self.first_run {
            let p = project.ok_or(CHANGED)?;
            let saved = history
                .iter()
                .find(|r| &r.id == id && r.state == "Completed")
                .ok_or(FINISH)?;
            if self.revisions != revisions(project)
                || !p.journal.saved(input)?
                || !p
                    .journal
                    .turns
                    .last()
                    .is_some_and(|t| t.id == input.id && t.runs == std::slice::from_ref(id))
                || saved.digest != self.digests[0]
            {
                return Err(CHANGED.into());
            }
            // Render at A's original position. Journal::path ends *before*
            // input.id, even for a newly created discussion or a fork.
            let a = self.request.render(store, project, history)?;
            if saved
                .attempts
                .first()
                .is_none_or(|x| x.request.text != a.text)
            {
                return Err(
                    "The original request or evidence changed. Start a new comparison.".into(),
                );
            }
            a
        } else {
            if self.revisions != revisions(project) {
                return Err(CHANGED.into());
            }
            self.request.build(store, project, history)?
        };
        let second = second_preview(store, &self.request, &self.second_model, &first)?;
        for (i, preview) in [&first, &second].into_iter().enumerate() {
            if preview.limit != self.limits[i] {
                return Err(
                    "Destination capacity changed. Review the inputs in a new comparison.".into(),
                );
            }
            if preview.digest != self.digests[i] {
                return Err("The reviewed inputs, destination or provider session changed. Start a new comparison.".into());
            }
        }
        Ok(if self.first_run.is_some() {
            second
        } else {
            first
        })
    }

    fn launch(&self, store: &Storage) -> Result<Progress, String> {
        let mut input = self.request.input.clone();
        let second = self.first_run.is_some();
        if second {
            input.thread_id = Some(input.thread_id.unwrap_or_else(|| input.id.clone()));
            input.fork = None;
            input.id = uid();
            input.project_id = Some(self.project_id().into());
        }
        store.start_turn(&input, false, |project, history| {
            let preview = self.current(store, project, history)?;
            let mut run = preview.approved(&input, &self.digests[usize::from(second)])?;
            let record = run.chat.as_mut().ok_or("Missing conversation record.")?;
            record.comparison = Some(Link {
                first_run: self.first_run.clone().unwrap_or_else(|| run.id.clone()),
                second_model: self.second_model.clone(),
            });
            Ok(run)
        })
    }
}

impl Storage {
    fn comparison_slot(&self) -> Result<std::sync::MutexGuard<'_, Option<Comparison>>, String> {
        self.comparison.lock().map_err(|_| EXPIRED.to_owned())
    }

    pub fn prepare_comparison(
        &self,
        request: ChatRequest,
        digest: String,
        second_model: String,
    ) -> Result<ComparisonPreview, String> {
        let mut slot = self.comparison_slot()?;
        *slot = None;
        if request.retry_run.is_some() {
            return Err("Start a comparison with a new question.".into());
        }
        let (first, second, versions) = self.inspect_chat(request.input.project_id.as_deref(), |project, history| {
            let first = request.build(self, project, history)?;
            if first.digest != digest {
                return Err("The original preview changed. Check the refreshed request and start a new comparison.".into());
            }
            let second = second_preview(self, &request, &second_model, &first)?;
            Ok((first, second, revisions(project)))
        })?;
        let mut plan = Comparison {
            id: uid(),
            request,
            second_model,
            digests: [first.digest.clone(), second.digest],
            limits: [first.limit, second.limit],
            revisions: versions,
            first_run: None,
            approval: None,
        };
        let review = plan.review(first);
        *slot = Some(plan);
        Ok(review)
    }

    pub fn review_second(&self, comparison_id: String) -> Result<ComparisonPreview, String> {
        let mut slot = self.comparison_slot()?;
        if self.active.lock().map_err(|_| FINISH)?.is_some() {
            return Err(FINISH.into());
        }
        let mut plan = slot
            .take_if(|p| p.id == comparison_id && p.first_run.is_some() && p.approval.is_none())
            .ok_or(EXPIRED)?;
        let preview = self.inspect_chat(Some(plan.project_id()), |project, history| {
            plan.current(self, project, history)
        })?;
        let review = plan.review(preview);
        *slot = Some(plan);
        Ok(review)
    }

    pub fn approve_comparison(
        &self,
        comparison_id: String,
        approval: String,
    ) -> Result<Progress, String> {
        let mut slot = self.comparison_slot()?;
        // Taking the plan before validation makes a failed approval single-use too.
        let mut plan = slot
            .take_if(|p| p.id == comparison_id && p.approval.as_ref() == Some(&approval))
            .ok_or(EXPIRED)?;
        plan.approval = None;
        let progress = plan.launch(self)?;
        if plan.first_run.is_none() {
            plan.first_run = Some(progress.run.id.clone());
            // Only the delivery of the first reply may advance the journal.
            plan.revisions = Some((
                progress.project.revision,
                progress.project.journal.revision + 1,
            ));
            *slot = Some(plan);
        }
        Ok(progress)
    }

    // Pausing preserves the frozen inputs only. Consume the displayed approval
    // under the same lock as launch so it cannot be reused after a resume.
    pub fn withdraw_second(&self, comparison_id: String, approval: String) -> Result<(), String> {
        let mut slot = self.comparison_slot()?;
        let plan = slot
            .as_mut()
            .filter(|p| {
                p.id == comparison_id
                    && p.first_run.is_some()
                    && p.approval.as_ref() == Some(&approval)
            })
            .ok_or(EXPIRED)?;
        plan.approval = None;
        Ok(())
    }

    pub fn cancel_comparison(&self, comparison_id: String) -> Result<(), String> {
        self.comparison_slot()?.take_if(|p| p.id == comparison_id);
        Ok(())
    }
}
