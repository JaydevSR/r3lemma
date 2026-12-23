//! Project-private navigation and researcher-approved guidance. Grouping and
//! hiding affect discovery only. Context follows immutable parent turn IDs.
use super::*;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fork {
    pub turn_id: String,
    pub quote: String,
    pub alternative: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<Anchor>,
}

// A location is private journal data. It never forms part of the quoted
// guidance. UTF-16 indices refer to the unmodified answer in the webview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Anchor {
    run: Option<String>,
    start: usize,
    end: usize,
    before: String,
    after: String,
}

impl Fork {
    pub(in crate::storage) fn matches(&self, turn: &Turn, text: &str) -> bool {
        let Some(location) = &self.anchor else {
            return text.contains(&self.quote);
        };
        if location.run.as_ref() != turn.runs.last() {
            return false;
        }
        let units: Vec<_> = text.encode_utf16().collect();
        let (start, end) = (location.start, location.end);
        let Some(span) = units.get(start..end) else {
            return false;
        };
        if !self.quote.encode_utf16().eq(span.iter().copied()) {
            return false;
        }
        let mut left = start.saturating_sub(32);
        let mut right = units.len().min(end + 32);
        if units
            .get(left)
            .is_some_and(|x| (0xdc00..=0xdfff).contains(x))
        {
            left += 1;
        }
        if units
            .get(right)
            .is_some_and(|x| (0xdc00..=0xdfff).contains(x))
        {
            right -= 1;
        }
        location
            .before
            .encode_utf16()
            .eq(units[left..start].iter().copied())
            && location
                .after
                .encode_utf16()
                .eq(units[end..right].iter().copied())
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Organization {
    pub topics: Vec<Topic>,
    pub hidden: Vec<String>,
    pub names: BTreeMap<String, String>,
    pub kept: BTreeMap<String, String>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Topic {
    id: String,
    title: String,
    turns: Vec<String>,
    aliases: Vec<String>,
    section: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Note {
    pub id: String,
    pub text: String,
    pub turn_id: String,
    pub scope: String,
}

impl Journal {
    pub(in crate::storage) fn forget_section(&mut self, id: &str, root: &str) -> bool {
        let org = &mut self.organization;
        let before = org.kept.len();
        org.kept.retain(|_, section| section != id);
        let mut changed = before != org.kept.len();
        for topic in &mut org.topics {
            if topic.section == id {
                topic.section = root.into();
                changed = true;
            }
        }
        changed
    }

    pub(in crate::storage) fn forget_thread(&mut self, thread: &str, removed: &HashSet<String>) {
        self.threads.retain(|t| t.id != thread);
        self.turns.retain(|t| t.thread_id != thread);
        let org = &mut self.organization;
        org.notes.retain(|note| !removed.contains(&note.turn_id));
        let mut discarded = HashSet::from([thread.to_owned()]);
        org.topics.retain_mut(|topic| {
            topic.turns.retain(|id| !removed.contains(id));
            if topic.turns.is_empty() {
                discarded.insert(topic.id.clone());
                return false;
            }
            true
        });
        org.names.retain(|id, _| !discarded.contains(id));
        org.kept.retain(|id, _| !discarded.contains(id));
        org.hidden.retain(|id| !discarded.contains(id));
    }

    pub(super) fn check_organization(&self) -> Result<(), String> {
        let invalid = "Invalid private discussion, topic or guidance link.";
        let mut threads: HashSet<_> = self.threads.iter().map(|t| &t.id).collect();
        let turns: HashMap<_, _> = self
            .turns
            .iter()
            .enumerate()
            .map(|(i, t)| (&t.id, (i, t)))
            .collect();
        for thread in &self.threads {
            let (start, first) = turns.get(&thread.id).ok_or(invalid)?;
            if first.thread_id != thread.id || (thread.automatic && thread.fork.is_none()) {
                return Err(invalid.into());
            }
            if let Some(f) = &thread.fork {
                if turns.get(&f.turn_id).is_none_or(|(i, _)| i >= start)
                    || f.quote.len() > 500_000
                    || f.quote.trim().is_empty()
                    || f.alternative
                        .as_ref()
                        .is_some_and(|s| s.trim().is_empty() || s.len() > 50_000)
                {
                    return Err(invalid.into());
                }
            }
        }
        let org = &self.organization;
        let mut grouped = HashSet::new();
        for t in &org.topics {
            if !valid_id(&t.id)
                || !threads.insert(&t.id)
                || t.title.trim().is_empty()
                || t.turns.is_empty()
                || t.turns
                    .iter()
                    .any(|id| !turns.contains_key(id) || !grouped.insert(id))
            {
                return Err(invalid.into());
            }
        }
        if org
            .hidden
            .iter()
            .chain(org.kept.keys())
            .chain(org.names.keys())
            .any(|id| !threads.contains(id))
            || org.names.values().any(|name| name.trim().is_empty())
        {
            return Err(invalid.into());
        }
        let mut notes = HashSet::new();
        for n in &org.notes {
            if !valid_id(&n.id)
                || !notes.insert(&n.id)
                || !turns.contains_key(&n.turn_id)
                || n.text.trim().is_empty()
                || n.text.len() > 100_000
                || !matches!(n.scope.as_str(), "private" | "branch" | "project")
            {
                return Err(invalid.into());
            }
        }
        Ok(())
    }

    pub(in crate::storage) fn path<'a>(
        &'a self,
        input: &'a Submission,
    ) -> Result<(Vec<&'a Turn>, Vec<&'a Fork>), String> {
        let end = self
            .turns
            .iter()
            .position(|t| t.id == input.id)
            .unwrap_or(self.turns.len());
        self.ancestry(input.thread_id.as_deref(), input.fork.as_ref(), end)
    }

    pub(in crate::storage) fn ancestry<'a>(
        &'a self,
        mut thread: Option<&'a str>,
        mut fork: Option<&'a Fork>,
        mut end: usize,
    ) -> Result<(Vec<&'a Turn>, Vec<&'a Fork>), String> {
        let mut path = vec![];
        let mut forks = vec![];
        loop {
            if let Some(id) = thread {
                path.extend(self.turns[..end].iter().rev().filter(|t| t.thread_id == id));
                fork = self
                    .threads
                    .iter()
                    .find(|t| t.id == id)
                    .ok_or("Missing discussion.")?
                    .fork
                    .as_ref();
            }
            let Some(parent) = fork else { break };
            let index = self.turns[..end]
                .iter()
                .position(|t| t.id == parent.turn_id)
                .ok_or("The parent message is missing.")?;
            if !forks.is_empty() && index + 1 >= end {
                return Err("Invalid circular discussion.".into());
            }
            forks.push(parent);
            thread = Some(&self.turns[index].thread_id);
            end = index + 1;
        }
        path.reverse();
        forks.reverse();
        Ok((path, forks))
    }

    // Undo only the automatic placement of a single completed exchange.
    // A real side discussion or a branch with new material stays separate.
    pub(super) fn rejoin(&mut self, thread: &str, db: &Connection) -> Result<(), String> {
        let blocked = "This branch has separate work. Keep it as a side discussion.";
        let fork = self
            .threads
            .iter()
            .find(|t| t.id == thread && t.automatic)
            .and_then(|t| t.fork.as_ref())
            .ok_or(blocked)?;
        let parent = self
            .turns
            .iter()
            .find(|t| t.id == fork.turn_id)
            .ok_or(blocked)?
            .thread_id
            .clone();
        let org = &self.organization;
        if self.turns.iter().filter(|t| t.thread_id == thread).count() != 1
            || self
                .threads
                .iter()
                .any(|t| t.fork.as_ref().is_some_and(|f| f.turn_id == thread))
            || org.kept.contains_key(thread)
            || org.names.contains_key(thread)
            || org.hidden.iter().any(|id| id == thread)
            || org
                .notes
                .iter()
                .any(|n| n.turn_id == thread && n.scope == "branch")
        {
            return Err(blocked.into());
        }
        let t = self
            .turns
            .iter_mut()
            .find(|t| t.id == thread)
            .ok_or(blocked)?;
        let run = t.runs.last().ok_or(blocked)?;
        self.decisions.push(runs::branch_dismissal(db, run)?);
        t.thread_id = parent;
        self.threads.retain(|d| d.id != thread);
        self.revision += 1;
        Ok(())
    }

    pub(in crate::storage) fn organize(
        &mut self,
        turn_id: &str,
        label: Option<&str>,
        parent: Option<(&str, &str)>,
        section: &str,
    ) {
        let Some(index) = self.turns.iter().position(|t| t.id == turn_id) else {
            return;
        };
        let previous = self.turns[index].thread_id.clone();
        let question = self.turns[index].question.to_lowercase();
        if let Some((id, quote)) = parent {
            let explicit = [
                "separately",
                "separate discussion",
                "new branch",
                "side question",
            ]
            .iter()
            .any(|s| question.contains(s));
            if explicit
                && !question.contains("not separately")
                && !question.contains("don't")
                && previous != turn_id
                && self.turns[..index]
                    .iter()
                    .any(|t| t.id == id && t.thread_id == previous)
            {
                let title = self.turns[index].question.trim().chars().take(80).collect();
                self.threads.push(Thread {
                    id: turn_id.into(),
                    title,
                    automatic: true,
                    fork: Some(Fork {
                        turn_id: id.into(),
                        quote: quote.into(),
                        alternative: None,
                        anchor: Some(Anchor {
                            run: self.turns[..index]
                                .iter()
                                .find(|t| t.id == id)
                                .and_then(|t| t.runs.last().cloned()),
                            start: 0,
                            end: quote.encode_utf16().count(),
                            before: String::new(),
                            after: String::new(),
                        }),
                    }),
                });
                self.turns[index].thread_id = turn_id.into();
            }
        }
        let turn = &self.turns[index];
        // Real branches already have their own entry. Do not copy their content
        // into a topic in the parent discussion.
        if self
            .threads
            .iter()
            .any(|d| d.id == turn.thread_id && d.fork.is_some())
        {
            return;
        }
        let org = &mut self.organization;
        let previous = self.turns[..index]
            .iter()
            .rev()
            .filter(|t| t.thread_id == turn.thread_id)
            .find_map(|t| org.topics.iter().position(|g| g.turns.contains(&t.id)));
        let reference = label
            .map(|s| s.strip_prefix("topic:").unwrap_or(s))
            .filter(|s| valid_id(s));
        let name = label.filter(|s| !valid_id(s) && !s.starts_with("topic:"));
        let target = match name {
            Some(label) => org.topics.iter().position(|g| {
                g.section == section
                    && (g.title.eq_ignore_ascii_case(label)
                        || g.aliases
                            .iter()
                            .any(|alias| alias.eq_ignore_ascii_case(label)))
            }),
            None => reference
                .and_then(|id| {
                    org.topics
                        .iter()
                        .position(|g| g.section == section && g.id == id)
                })
                .or(previous),
        };
        if let Some(idx) = target {
            org.topics[idx].turns.push(turn_id.into());
        } else if let Some(label) = name {
            org.topics.push(Topic {
                id: Uuid::new_v4().to_string(),
                title: label.into(),
                turns: vec![turn_id.into()],
                aliases: vec![label.into()],
                section: section.into(),
            })
        }
    }
}
