//! Personal and project preferences are both machine-local. No CLI identities
//! are queried or stored. An in-app sign-in change invalidates saved approvals.
use super::*;
use std::collections::BTreeMap;

pub type Roles = BTreeMap<String, String>;
#[derive(Default, Serialize)]
pub struct Defaults {
    pub personal: Roles,
    pub project: Roles,
    #[serde(skip)]
    sessions: Roles,
}

impl Defaults {
    pub(super) fn pick(&self, role: &str, fallback: &str) -> (String, String) {
        for (name, choices) in [("Project", &self.project), ("Personal", &self.personal)] {
            for key in [role, "default"] {
                if let Some(model) = choices.get(key) {
                    return (
                        if model == "Simulation" {
                            fallback.to_string()
                        } else {
                            model.clone()
                        },
                        format!("{name} {key}"),
                    );
                }
            }
        }
        (fallback.into(), "Simulation".into())
    }
    pub(super) fn session(&self, settings: &Settings) -> String {
        let epochs: Vec<_> = std::iter::once(&settings.model)
            .chain(&settings.workers)
            .filter_map(|m| self.sessions.get(m.split(':').next()?).map(String::as_str))
            .collect();
        if epochs.is_empty() {
            String::new()
        } else {
            backup::checksum(epochs.join("/").as_bytes())
        }
    }
    pub(super) fn model_session(&self, model: &str) -> Option<&str> {
        self.sessions
            .get(model.split(':').next()?)
            .map(String::as_str)
    }
}

impl Storage {
    fn role_db(&self) -> Result<Connection, String> {
        let db = self.registry()?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS role_defaults(owner TEXT, role TEXT, choice TEXT NOT NULL, PRIMARY KEY(owner,role)) STRICT;").map_err(registry_error)?;
        Ok(db)
    }
    pub fn change_session(&self, provider: &str) -> Result<(), String> {
        self.role_db()?
            .execute(
                "INSERT OR REPLACE INTO role_defaults VALUES ('session',?1,?2)",
                params![provider, Uuid::new_v4().to_string()],
            )
            .map_err(registry_error)?;
        Ok(())
    }
    pub fn roles(&self, id: &str) -> Result<Defaults, String> {
        let db = self.role_db()?;
        let mut result = Defaults::default();
        let mut query = db
            .prepare("SELECT owner,role,choice FROM role_defaults WHERE owner IN ('','session',?1)")
            .map_err(registry_error)?;
        let mut rows = query.query([id]).map_err(registry_error)?;
        while let Some(row) = rows.next().map_err(registry_error)? {
            let map = match row.get::<_, String>(0).map_err(registry_error)?.as_str() {
                "" => &mut result.personal,
                "session" => &mut result.sessions,
                _ => &mut result.project,
            };
            map.insert(
                row.get(1).map_err(registry_error)?,
                row.get(2).map_err(registry_error)?,
            );
        }
        Ok(result)
    }
    pub fn set_role(&self, id: String, role: String, choice: Option<String>) -> Result<(), String> {
        let db = self.role_db()?;
        if !id.is_empty() {
            lookup(&db, &id)?;
        }
        if !matches!(
            role.as_str(),
            "default"
                | "initialization"
                | "orchestration"
                | "investigation"
                | "literature"
                | "review"
                | "editing"
        ) || (role == "initialization" && !id.is_empty())
        {
            return Err("Choose a supported role.".into());
        }
        if let Some(model) = choice {
            if model != "Simulation" {
                crate::providers::check(&model)?;
            }
            db.execute(
                "INSERT OR REPLACE INTO role_defaults VALUES (?1,?2,?3)",
                params![id, role, model],
            )
        } else {
            db.execute(
                "DELETE FROM role_defaults WHERE owner=?1 AND role=?2",
                params![id, role],
            )
        }
        .map_err(registry_error)?;
        Ok(())
    }
}

#[test]
fn precedence_and_reset_stay_local() {
    let dir = tempfile::tempdir().unwrap();
    let store = Storage::new(dir.path().into());
    let mut roles = store.roles("").unwrap();
    assert_eq!(roles.pick("editing", "Sim Editor").0, "Sim Editor");
    roles.personal.insert("default".into(), "a".into());
    roles.personal.insert("editing".into(), "b".into());
    roles.project.insert("default".into(), "c".into());
    roles.project.insert("editing".into(), "d".into());
    assert_eq!(roles.pick("editing", "").0, "d");
    roles.project.remove("editing");
    assert_eq!(roles.pick("editing", "").0, "c");
    roles.project.clear();
    assert_eq!(roles.pick("editing", "").0, "b");
    assert_eq!(roles.pick("review", "").0, "a");
}
