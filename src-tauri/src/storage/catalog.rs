//! Machine preferences live in the registry, never in a research project.
//! Only the provider snapshot can grant capabilities for launch validation.
use super::{registry_error, Connection, Storage, TransactionBehavior};
use crate::providers::{self, catalog_id, Model, Status};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Default, Deserialize, Serialize)]
struct Preferences {
    port: Option<u16>,
    local: Option<Vec<String>>,
    custom: BTreeSet<String>,
    favorites: BTreeSet<String>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum ProviderEdit {
    Server { port: Option<u16> },
    Refresh { port: u16 },
    Custom { choice: String, add: bool },
    Favorite { choice: String, favorite: bool },
}

fn read(db: &Connection) -> Result<Preferences, String> {
    let saved: Option<String> = db
        .query_row(
            "SELECT settings FROM provider_settings WHERE id=1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(registry_error)?;
    match saved {
        None => Ok(Preferences::default()),
        Some(raw) => {
            serde_json::from_str(&raw).map_err(|_| "Cannot read saved provider preferences.".into())
        }
    }
}

impl Preferences {
    fn models(&self, base: &[Status]) -> Vec<Status> {
        let mut result = base.to_vec();
        for status in &mut result {
            let prefix = if status.provider == "local" {
                status.port = self.port;
                let Some(port) = self.port else { continue };
                status.catalog_note = match &self.local {
                    None => "Refresh to list models or add a model ID manually.",
                    Some(ids) if ids.is_empty() => {
                        "The server reported no models at the last refresh."
                    }
                    Some(_) => "Models from your last refresh. Availability can change.",
                }
                .into();
                if let Some(ids) = &self.local {
                    status.models = ids.iter().map(|id| Model::plain(id, "local")).collect();
                }
                format!("local:{port}:")
            } else {
                format!("{}:", status.provider)
            };
            let mut custom = vec![];
            for id in self
                .custom
                .iter()
                .filter_map(|choice| choice.strip_prefix(&prefix))
            {
                if !status.models.iter().any(|m| m.info.matches(id)) {
                    custom.push(Model::plain(id, "custom"));
                }
            }
            status.models.extend(custom);
            for model in &mut status.models {
                model.favorite = std::iter::once(&model.info.id)
                    .chain(&model.info.aliases)
                    .any(|id| self.favorites.contains(&format!("{prefix}{id}")));
            }
            status.models.sort_by_key(|m| (!m.favorite, m.info.legacy));
        }
        result
    }

    fn set_port(&mut self, port: Option<u16>) -> Result<(), String> {
        if port == Some(0) {
            return Err("Choose a local port from 1 to 65535.".into());
        }
        if port != self.port {
            self.local = None;
            self.port = port;
        }
        if port.is_none() {
            self.custom.retain(|c| !c.starts_with("local:"));
            self.favorites.retain(|c| !c.starts_with("local:"));
        }
        Ok(())
    }

    fn listed(&self, choice: &str, base: &[Status]) -> Result<bool, String> {
        let (provider, id) = catalog_id(choice, self.port)?;
        Ok(if provider == "local" {
            self.local
                .as_ref()
                .is_some_and(|ids| ids.iter().any(|s| s == id))
        } else {
            base.iter()
                .any(|s| s.provider == provider && s.models.iter().any(|m| m.info.matches(id)))
        })
    }

    fn edit(
        &mut self,
        change: ProviderEdit,
        base: &[Status],
        discovered: Option<Vec<String>>,
    ) -> Result<(), String> {
        match change {
            ProviderEdit::Server { port } => self.set_port(port)?,
            ProviderEdit::Refresh { port } => {
                self.set_port(Some(port))?;
                self.local = discovered;
            }
            ProviderEdit::Custom { choice, add } => {
                let listed = self.listed(&choice, base)?;
                if add {
                    if listed || self.custom.contains(&choice) {
                        return Err("That model is already listed.".into());
                    }
                    if self.custom.len() >= 500 {
                        return Err("Remove an unused custom model before adding another.".into());
                    }
                    self.custom.insert(choice);
                } else {
                    self.custom.remove(&choice);
                    self.favorites.remove(&choice);
                }
            }
            ProviderEdit::Favorite { choice, favorite } => {
                if !self.listed(&choice, base)? && !self.custom.contains(&choice) {
                    return Err("Add this model in Provider settings before favoriting it.".into());
                }
                if favorite {
                    self.favorites.insert(choice);
                } else {
                    self.favorites.remove(&choice);
                    let (provider, id) = catalog_id(&choice, self.port)?;
                    if let Some(model) = base
                        .iter()
                        .find(|s| s.provider == provider)
                        .and_then(|s| s.models.iter().find(|m| m.info.matches(id)))
                    {
                        for related in std::iter::once(&model.info.id).chain(&model.info.aliases) {
                            self.favorites.remove(&format!("{provider}:{related}"));
                        }
                    }
                }
            }
        }
        Ok(())
    }
}

impl Storage {
    fn provider_registry(&self) -> Result<Connection, String> {
        let db = self.registry()?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS provider_settings (
            id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL
        ) STRICT;",
        )
        .map_err(registry_error)?;
        Ok(db)
    }

    pub fn provider_list(&self) -> Result<Vec<Status>, String> {
        let preferences = read(&self.provider_registry()?)?;
        Ok(preferences.models(&providers::list()))
    }

    pub fn edit_provider(&self, change: ProviderEdit) -> Result<Vec<Status>, String> {
        // Never keep a database lock across discovery. A failed refresh leaves
        // both the previous destination and its last known model list intact.
        let discovered = match &change {
            ProviderEdit::Refresh { port } => Some(providers::local_models(*port)?),
            _ => None,
        };
        let base = providers::list();
        let mut db = self.provider_registry()?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(registry_error)?;
        let mut prefs = read(&tx)?;
        prefs.edit(change, &base, discovered)?;
        tx.execute(
            "INSERT INTO provider_settings (id,settings) VALUES(1,?1)
             ON CONFLICT(id) DO UPDATE SET settings=excluded.settings",
            [serde_json::to_string(&prefs).map_err(|_| "Cannot encode provider preferences.")?],
        )
        .map_err(registry_error)?;
        tx.commit().map_err(registry_error)?;
        Ok(prefs.models(&base))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_settings_stay_scoped_to_the_saved_port() {
        let mut prefs = Preferences::default();
        let choice = "local:3000:paper:7b";
        let add = || ProviderEdit::Custom {
            choice: choice.into(),
            add: true,
        };
        assert!(prefs.edit(add(), &[], None).is_err());
        prefs.set_port(Some(3000)).unwrap();
        prefs.edit(add(), &[], None).unwrap();
        assert!(prefs.edit(add(), &[], None).is_err());
        prefs
            .edit(
                ProviderEdit::Favorite {
                    choice: choice.into(),
                    favorite: true,
                },
                &[],
                None,
            )
            .unwrap();
        prefs
            .edit(
                ProviderEdit::Refresh { port: 3001 },
                &[],
                Some(vec!["paper:7b".into()]),
            )
            .unwrap();
        assert!(prefs.listed("local:3001:paper:7b", &[]).unwrap());
        assert!(!prefs.favorites.contains("local:3001:paper:7b"));
        assert!(prefs.listed(choice, &[]).is_err());
        prefs.set_port(Some(3000)).unwrap();
        assert!(prefs.local.is_none());
        assert!(prefs.favorites.contains(choice));
        prefs.set_port(None).unwrap();
        assert!(prefs.custom.is_empty() && prefs.favorites.is_empty());
    }

    #[test]
    fn model_preferences_cannot_confer_capabilities() {
        let mut prefs = Preferences::default();
        for choice in [
            "unknown:abc",
            "codex:test?tier=priority",
            "claude:sonnet?effort=high",
            "local:0:bad",
        ] {
            let change = ProviderEdit::Custom {
                choice: choice.into(),
                add: true,
            };
            assert!(prefs.edit(change, &[], None).is_err());
        }
        assert!(prefs.custom.is_empty());
        let choice = "codex:manual";
        prefs
            .edit(
                ProviderEdit::Custom {
                    choice: choice.into(),
                    add: true,
                },
                &[],
                None,
            )
            .unwrap();
        assert!(!prefs.listed(choice, &[]).unwrap());
        assert!(!prefs.custom.contains("claude:manual"));
    }
}
