//! Offline project storage for the native preview.
//! It never opens the web tester database. Windows clients may store only
//! opaque OS-protected credential blobs, never provider key text.
use std::{fmt, path::Path};
use rusqlite::{Connection, params};
pub mod transfer; pub mod quota;

#[derive(Debug, PartialEq, Eq)]
pub struct Project {
    pub local_id: i64,
    pub name: String,
    pub description: String,
}

#[derive(Debug)]
pub enum ProjectError {
    Invalid(&'static str),
    Storage(rusqlite::Error),
}

impl fmt::Display for ProjectError {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(message) => out.write_str(message),
            Self::Storage(_) => out.write_str("Could not access local project storage."),
        }
    }
}

impl std::error::Error for ProjectError {}
impl From<rusqlite::Error> for ProjectError {
    fn from(error: rusqlite::Error) -> Self { Self::Storage(error) }
}

pub struct Projects(Connection);
pub struct VaultEntry {
    pub id: i64,
    pub provider: String,
    pub label: String,
    pub project_title: Option<String>,
}

impl Projects {
    pub fn open_preview(path: &Path) -> Result<Self, ProjectError> {
        if path.file_name().and_then(|n| n.to_str()) != Some("ntk-native-preview.sqlite") {
            return Err(ProjectError::Invalid("Choose a separate native preview database."));
        }
        let mut conn = Connection::open(path)?;
        conn.busy_timeout(std::time::Duration::from_secs(4))?;
        conn.execute_batch("CREATE TABLE IF NOT EXISTS native_preview_projects (
            local_id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS preview_practice (
            id INTEGER PRIMARY KEY, outcome TEXT NOT NULL,
            checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS preview_settings (
            name TEXT PRIMARY KEY, value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS native_vault (
            id INTEGER PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL,
            sealed BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS native_connection_checks (
            id INTEGER PRIMARY KEY, provider TEXT NOT NULL, outcome TEXT NOT NULL,
            models INTEGER NOT NULL, checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );")?;
        transfer::migrate(&mut conn)?; quota::migrate(&conn)?;
        Ok(Self(conn))
    }

    pub fn add(&self, name: &str, description: &str) -> Result<i64, ProjectError> {
        let name = name.trim();
        let description = description.trim();
        if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
            return Err(ProjectError::Invalid("Enter a project name using 1 to 100 characters."));
        }
        if description.chars().count() > 500 || description.chars().any(|c| c.is_control() && !matches!(c,'\n'|'\t')) {
            return Err(ProjectError::Invalid("Keep the description under 501 characters."));
        }
        self.0.execute(
            "INSERT INTO native_preview_projects (name, description) VALUES (?1, ?2)",
            params![name, description],
        )?;
        Ok(self.0.last_insert_rowid())
    }

    pub fn list(&self) -> Result<Vec<Project>, ProjectError> {
        let mut query = self.0.prepare(
            "SELECT local_id, name, description FROM native_preview_projects ORDER BY local_id DESC"
        )?;
        Ok(query.query_map([], |row| Ok(Project {
            local_id: row.get(0)?, name: row.get(1)?, description: row.get(2)?,
        }))?.collect::<Result<_,_>>()?)
    }

    pub fn record_practice(&self, outcome: &str) -> Result<(), ProjectError> {
        if !matches!(outcome, "Connection works" | "Key rejected" | "Too many requests") {
            return Err(ProjectError::Invalid("Choose a sample outcome."));
        }
        self.0.execute("INSERT INTO preview_practice(outcome) VALUES (?1)", [outcome])?;
        Ok(())
    }

    pub fn practice_history(&self) -> Result<Vec<String>, ProjectError> {
        let mut query = self.0.prepare(
            "SELECT outcome,checked_at FROM preview_practice ORDER BY id DESC LIMIT 100"
        )?;
        Ok(query.query_map([], |r| {
            let outcome: String = r.get(0)?;
            let timestamp: String = r.get(1)?;
            Ok(format!("Practice · {outcome} · {timestamp} UTC"))
        })?.collect::<Result<_,_>>()?)
    }

    pub fn practice_count(&self) -> Result<i32, ProjectError> {
        Ok(self.0.query_row("SELECT count(*) FROM preview_practice", [], |r| r.get(0))?)
    }

    pub fn dark_mode(&self) -> Result<bool, ProjectError> {
        Ok(self.0.query_row(
            "SELECT EXISTS(SELECT 1 FROM preview_settings WHERE name='appearance' AND value='dark')",
            [], |r| r.get(0)
        )?)
    }

    pub fn set_dark_mode(&self, enabled: bool) -> Result<(), ProjectError> {
        self.0.execute(
            "INSERT INTO preview_settings(name,value) VALUES('appearance',?1)
             ON CONFLICT(name) DO UPDATE SET value=excluded.value",
            [if enabled { "dark" } else { "light" }],
        )?;
        Ok(())
    }

    pub fn save_protected_key(&self, provider: &str, label: &str, protected: &[u8]) -> Result<(), ProjectError> {
        let label = label.trim();
        if label.is_empty() || label.chars().count() > 60 || label.chars().any(char::is_control)
            || protected.is_empty() || protected.len() > 16_384 {
            return Err(ProjectError::Invalid("Use a short key label and valid protected key."));
        }
        self.0.execute("INSERT INTO native_vault(provider,label,sealed) VALUES(?1,?2,?3)",
            params![provider,label,protected])?;
        Ok(())
    }
    pub fn rename_key(&self,id:i64,label:&str)->Result<(),ProjectError>{
        let label=label.trim();
        if label.is_empty() || label.chars().count()>60 || label.chars().any(char::is_control){
            return Err(ProjectError::Invalid("Use a key label of 1 to 60 characters."));
        }
        let changed=self.0.execute("UPDATE native_vault SET label=?1 WHERE id=?2",params![label,id])?;
        if changed!=1{return Err(ProjectError::Invalid("Saved key no longer exists."));}
        Ok(())
    }
    pub fn guide_completed(&self)->Result<bool,ProjectError>{
        Ok(self.0.query_row("SELECT EXISTS(SELECT 1 FROM preview_settings WHERE name='guide-completed' AND value='yes')",[],|r|r.get(0))?)
    }
    pub fn finish_guide(&self)->Result<(),ProjectError>{
        self.0.execute("INSERT INTO preview_settings(name,value) VALUES('guide-completed','yes') ON CONFLICT(name) DO UPDATE SET value='yes'",[])?;
        Ok(())
    }
    pub fn vault_list(&self) -> Result<Vec<VaultEntry>, ProjectError> {
        let mut query = self.0.prepare("SELECT v.id,v.provider,v.label,p.name FROM native_vault v LEFT JOIN native_preview_projects p ON p.local_id=v.project_id ORDER BY v.id DESC")?;
        Ok(query.query_map([], |r| Ok(VaultEntry { id:r.get(0)?,provider:r.get(1)?,label:r.get(2)?,project_title:r.get(3)? }))?
            .collect::<Result<_,_>>()?)
    }
    pub fn protected_key(&self, id: i64) -> Result<(String,Vec<u8>), ProjectError> {
        Ok(self.0.query_row("SELECT provider,sealed FROM native_vault WHERE id=?1", [id],
            |r| Ok((r.get(0)?,r.get(1)?)))?)
    }
    pub fn delete_key(&self, id: i64) -> Result<(), ProjectError> {
        let tx=rusqlite::Transaction::new_unchecked(&self.0,rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("UPDATE preview_practice SET credential_id=NULL WHERE credential_id=?1",[id])?;
        tx.execute("UPDATE native_connection_checks SET credential_id=NULL WHERE credential_id=?1",[id])?;
        tx.execute("DELETE FROM native_saved_models WHERE credential_id=?1",[id])?;
        tx.execute("DELETE FROM native_quota_metrics WHERE snapshot_id IN (SELECT id FROM native_quota_snapshots WHERE credential_id=?1)",[id])?;
        tx.execute("DELETE FROM native_quota_snapshots WHERE credential_id=?1",[id])?;
        tx.execute("DELETE FROM native_vault WHERE id=?1", [id])?;
        tx.commit()?;
        Ok(())
    }
    pub fn record_connection(&self, provider: &str, outcome: &str, count: usize) -> Result<(), ProjectError> {
        self.0.execute("INSERT INTO native_connection_checks(provider,outcome,models) VALUES(?1,?2,?3)",
            params![provider,outcome,count as i64])?;
        Ok(())
    }
    pub fn connection_count(&self) -> Result<i32, ProjectError> {
        Ok(self.0.query_row("SELECT count(*) FROM native_connection_checks", [], |r|r.get(0))?)
    }
    pub fn connection_history(&self) -> Result<Vec<String>, ProjectError> {
        let mut query = self.0.prepare("SELECT provider,outcome,checked_at FROM native_connection_checks ORDER BY id DESC LIMIT 100")?;
        Ok(query.query_map([], |r| {
            let provider: String=r.get(0)?;
            let result: String=r.get(1)?;
            let time: String=r.get(2)?;
            Ok(format!("{provider} · {result} · {time} UTC"))
        })?.collect::<Result<_,_>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, time::{SystemTime, UNIX_EPOCH}};

    #[test]
    fn offline_projects_survive_reopen() -> Result<(), Box<dyn std::error::Error>> {
        let fixture = std::env::temp_dir().join(format!("ntk-native-test-{}-{}",
            std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()));
        fs::create_dir(&fixture)?;
        let file = fixture.join("ntk-native-preview.sqlite");
        let first = Projects::open_preview(&file)?;
        assert!(first.add(" ", "").is_err());
        assert!(first.add("Example", &"x".repeat(501)).is_err());
        let id = first.add("  Lagos Café  ", "SAMPLE: owner's offline project")?;
        first.record_practice("Key rejected")?;
        assert!(first.record_practice("invented outcome").is_err());
        first.set_dark_mode(true)?;
        drop(first);
        let second = Projects::open_preview(&file)?;
        assert_eq!(second.list()?, vec![Project {
            local_id: id, name: "Lagos Café".into(), description: "SAMPLE: owner's offline project".into()
        }]);
        assert!(Projects::open_preview(&fixture.join("ntk-api-tester.sqlite")).is_err());
        assert!(second.dark_mode()?);
        assert_eq!(second.practice_count()?,1);
        assert!(second.practice_history()?[0].starts_with("Practice · Key rejected"));
        drop(second);
        fs::remove_file(file)?;
        fs::remove_dir(fixture)?;
        Ok(())
    }
}
