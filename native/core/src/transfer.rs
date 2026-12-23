//! Portable workspace metadata; callers protect secrets before storage.
use super::{ProjectError, Projects};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use zeroize::Zeroize;

#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct Document {
    pub schema: u32, pub appearance: String,
    pub projects: Vec<Project>, pub keys: Vec<Key>,
    pub history: Vec<History>, pub models: Vec<Model>,
    #[serde(default,skip_serializing_if="Vec::is_empty")] pub quota_snapshots:Vec<crate::quota::Snapshot>,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct Project { pub id: i64, pub title: String, pub description: String }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct Key {
    pub id: i64, pub label: String, pub provider: String,
    #[serde(deserialize_with="nullable")]
    pub project_id: Option<i64>,
    pub secret: String
}
impl Drop for Key { fn drop(&mut self) { self.secret.zeroize(); } }
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct History {
    pub kind: String, pub label: String, pub status: String, pub time_unix_ms: i64,
    #[serde(deserialize_with="nullable")]
    pub credential_id: Option<i64>,
    pub model_count: u32,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
pub struct Model { pub credential_id: i64, pub name: String }
pub struct Sealed { pub id:i64, pub label:String, pub provider:String, pub project_id:Option<i64>, pub sealed:Vec<u8> }

fn nullable<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<i64>,D::Error>{ Option::deserialize(d) }
fn id_valid(id:i64)->bool { id > 0 && id <= i32::MAX.into() }
fn text_ok(s:&str, max:usize, empty:bool, desc:bool)->bool {
    (empty || !s.trim().is_empty()) && s.chars().count() <= max &&
        s.chars().all(|c| !c.is_control() || (desc && matches!(c, '\n'|'\t')))
}

impl Document {
    pub fn validate(&self)->Result<(),ProjectError> {
        let invalid=|| ProjectError::Invalid("The backup contains invalid or unsupported data.");
        if self.schema != 1 || !matches!(self.appearance.as_str(),"system"|"light"|"dark")
            || self.projects.len()>2000 || self.keys.len()>2000 || self.history.len()>10000 || self.models.len()>10000 || self.quota_snapshots.len()>10000 { return Err(invalid()); }
        let mut p = HashSet::new();
        for row in &self.projects {
            if !id_valid(row.id) || !p.insert(row.id) || !text_ok(&row.title,100,false,false) || !text_ok(&row.description,500,true,true) { return Err(invalid()); }
        }
        let mut k = HashSet::new();
        for row in &self.keys {
            if !id_valid(row.id) || !k.insert(row.id) || !text_ok(&row.label,160,false,false)
                || !text_ok(&row.provider,64,false,false) || row.project_id.is_some_and(|i| !p.contains(&i))
                || row.secret.is_empty() || row.secret.len()>4096 || row.secret.chars().any(char::is_control) { return Err(invalid()); }
        }
        for row in &self.history {
            if !matches!(row.kind.as_str(),"connection"|"practice")
                || !text_ok(&row.label,160,false,false) || !text_ok(&row.status,160,false,false)
                || !(0..=253402300799999).contains(&row.time_unix_ms) || row.model_count>100000
                || row.credential_id.is_some_and(|i| !k.contains(&i)) {return Err(invalid());}
        }
        if self.quota_snapshots.iter().any(|s|!k.contains(&s.credential_id)||!s.validate()){return Err(invalid());}
        let mut m = HashSet::new();
        for row in &self.models {
            if !k.contains(&row.credential_id) || !text_ok(&row.name,256,false,false) || !m.insert((row.credential_id,&row.name)) { return Err(invalid()); }
        }
        Ok(())
    }
    #[doc(hidden)]
    pub fn sample() -> Self {
        Self{schema:1,appearance:"dark".into(),projects:vec![Project{id:17,title:"Synthetic Ìbàdàn".into(),description:"Fixture only".into()}],
            keys:vec![Key{id:7,label:"Synthetic Key".into(),provider:"Groq".into(),project_id:Some(17),secret:"synthetic-dummy-only-not-a-provider-key".into()}],
            history:vec![History{kind:"connection".into(),label:"Groq".into(),status:"Connection works".into(),time_unix_ms:1735689643257,credential_id:Some(7),model_count:1}],
            quota_snapshots:vec![],models:vec![Model{credential_id:7,name:"sample-model".into()}]}
    }
}

pub(crate) fn migrate(conn:&mut Connection)->Result<(),ProjectError> {
    let tx=conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let version:i64=tx.pragma_query_value(None,"user_version",|r|r.get(0))?;
    if version==0 {
        tx.execute_batch("
            ALTER TABLE native_vault ADD COLUMN project_id INTEGER;
            ALTER TABLE preview_practice ADD COLUMN history_label TEXT NOT NULL DEFAULT 'Practice';
            ALTER TABLE preview_practice ADD COLUMN time_ms INTEGER;
            ALTER TABLE preview_practice ADD COLUMN credential_id INTEGER;
            ALTER TABLE preview_practice ADD COLUMN model_count INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE native_connection_checks ADD COLUMN time_ms INTEGER;
            ALTER TABLE native_connection_checks ADD COLUMN credential_id INTEGER;
            CREATE TABLE native_saved_models(credential_id INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY(credential_id,name));
            PRAGMA user_version=1;")?;
    } else if version!=1 {
        return Err(ProjectError::Invalid("This workspace was created by an unsupported app version."));
    }
    tx.commit()?;
    Ok(())
}
fn empty(conn:&Connection)->rusqlite::Result<bool> {
    conn.query_row("SELECT NOT EXISTS(SELECT 1 FROM native_preview_projects)
        AND NOT EXISTS(SELECT 1 FROM native_vault) AND NOT EXISTS(SELECT 1 FROM preview_practice)
        AND NOT EXISTS(SELECT 1 FROM native_connection_checks) AND NOT EXISTS(SELECT 1 FROM native_saved_models)",[],|r|r.get(0))
}
impl Projects {
    pub fn transfer_empty(&self)->Result<bool,ProjectError>{Ok(empty(&self.0)?)}
    pub fn appearance(&self)->Result<String,ProjectError>{
        Ok(self.0.query_row("SELECT value FROM preview_settings WHERE name='appearance'",[],|r|r.get(0)).optional()?.unwrap_or_else(||"system".into()))
    }
    pub fn set_appearance(&self,mode:&str)->Result<(),ProjectError>{
        if !matches!(mode,"system"|"light"|"dark"){return Err(ProjectError::Invalid("Choose System, Light or Dark."));}
        self.0.execute("INSERT INTO preview_settings(name,value) VALUES('appearance',?1) ON CONFLICT(name) DO UPDATE SET value=excluded.value",[mode])?;
        Ok(())
    }
    pub fn export_transfer(&self)->Result<(Document,Vec<Sealed>),ProjectError>{
        let tx=self.0.unchecked_transaction()?;
        let appearance=tx.query_row("SELECT value FROM preview_settings WHERE name='appearance'",[],|r|r.get(0)).optional()?.unwrap_or_else(||"system".into());
        let projects=tx.prepare("SELECT local_id,name,description FROM native_preview_projects ORDER BY local_id LIMIT 2001")?
            .query_map([],|r|Ok(Project{id:r.get(0)?,title:r.get(1)?,description:r.get(2)?}))?.collect::<Result<Vec<_>,_>>()?;
        let sealed=tx.prepare("SELECT id,label,provider,project_id,sealed FROM native_vault ORDER BY id LIMIT 2001")?
            .query_map([],|r|Ok(Sealed{id:r.get(0)?,label:r.get(1)?,provider:r.get(2)?,project_id:r.get(3)?,sealed:r.get(4)?}))?.collect::<Result<Vec<_>,_>>()?;
        let history=tx.prepare("
            SELECT 'practice',history_label,outcome,COALESCE(time_ms,unixepoch(checked_at)*1000),credential_id,model_count,id FROM preview_practice
            UNION ALL
            SELECT 'connection',provider,outcome,COALESCE(time_ms,unixepoch(checked_at)*1000),credential_id,models,id FROM native_connection_checks
            ORDER BY 4 ASC,7 ASC LIMIT 10001")?
            .query_map([],|r|Ok(History{kind:r.get(0)?,label:r.get(1)?,status:r.get(2)?,time_unix_ms:r.get(3)?,credential_id:r.get(4)?,model_count:r.get(5)?}))?.collect::<Result<Vec<_>,_>>()?;
        let models=tx.prepare("SELECT credential_id,name FROM native_saved_models ORDER BY credential_id,name LIMIT 10001")?
            .query_map([],|r|Ok(Model{credential_id:r.get(0)?,name:r.get(1)?}))?.collect::<Result<Vec<_>,_>>()?;
        let quota_snapshots=crate::quota::snapshots(&tx)?;
        tx.commit()?;
        if sealed.len() > 2000 { return Err(ProjectError::Invalid("This workspace exceeds the portable backup's key limit.")); }
        Ok((Document{schema:1,appearance,projects,keys:Vec::new(),history,models,quota_snapshots},sealed))
    }
    pub fn restore_transfer(&self,doc:&Document,sealed:&[&[u8]])->Result<(),ProjectError> {
        doc.validate()?;
        if doc.keys.len()!=sealed.len() || sealed.iter().any(|b|b.is_empty()||b.len()>16384){return Err(ProjectError::Invalid("The device could not protect every key."));}
        let tx=rusqlite::Transaction::new_unchecked(&self.0,rusqlite::TransactionBehavior::Immediate)?;
        if !empty(&tx)? {return Err(ProjectError::Invalid("Restore requires an empty workspace. Nothing was replaced."));}
        for p in &doc.projects {
            tx.execute("INSERT INTO native_preview_projects(local_id,name,description) VALUES(?1,?2,?3)",params![p.id,p.title,p.description])?;
        }
        for (k,b) in doc.keys.iter().zip(sealed) {
            tx.execute("INSERT INTO native_vault(id,provider,label,sealed,project_id) VALUES(?1,?2,?3,?4,?5)",params![k.id,k.provider,k.label,b,k.project_id])?;
        }
        for h in &doc.history {
            let rendered:Option<String>=tx.query_row("SELECT strftime('%Y-%m-%d %H:%M:%S', (?1 / 1000), 'unixepoch')",[h.time_unix_ms],|r|r.get(0))?;
            let checked=rendered.ok_or(ProjectError::Invalid("History includes an invalid date."))?;
            if h.kind=="practice" {
                tx.execute("INSERT INTO preview_practice(outcome,checked_at,history_label,time_ms,credential_id,model_count) VALUES(?1,?2,?3,?4,?5,?6)",
                    params![h.status,checked,h.label,h.time_unix_ms,h.credential_id,h.model_count])?;
            } else {
                tx.execute("INSERT INTO native_connection_checks(provider,outcome,models,checked_at,time_ms,credential_id) VALUES(?1,?2,?3,?4,?5,?6)",
                    params![h.label,h.status,h.model_count,checked,h.time_unix_ms,h.credential_id])?;
            }
        }
        for s in &doc.quota_snapshots {crate::quota::insert(&tx,s)?;}
        for model in &doc.models {
            tx.execute("INSERT INTO native_saved_models(credential_id,name) VALUES(?1,?2)",params![model.credential_id,model.name])?;
        }
        tx.execute("INSERT INTO preview_settings(name,value) VALUES('appearance',?1) ON CONFLICT(name) DO UPDATE SET value=excluded.value",[&doc.appearance])?;
        tx.commit()?;
        Ok(())
    }
    pub fn saved_models(&self)->Result<Vec<String>,ProjectError>{
        Ok(self.0.prepare("SELECT m.name || '  ·  ' || k.label FROM native_saved_models m JOIN native_vault k ON m.credential_id=k.id ORDER BY k.label,m.name LIMIT 10000")?
            .query_map([],|r|r.get(0))?.collect::<Result<Vec<_>,_>>()?)
    }
    pub fn record_key_connection(&self,id:i64,provider:&str,status:&str,models:&[String])->Result<(),ProjectError>{
        let tx=rusqlite::Transaction::new_unchecked(&self.0,rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("INSERT INTO native_connection_checks(provider,outcome,models,credential_id) VALUES(?1,?2,?3,(SELECT id FROM native_vault WHERE id=?4))",
            params![provider,status,models.len() as i64,id])?;
        if !models.is_empty() && tx.query_row("SELECT EXISTS(SELECT 1 FROM native_vault WHERE id=?1)",[id],|r|r.get::<_,bool>(0))? {
            tx.execute("DELETE FROM native_saved_models WHERE credential_id=?1",[id])?;
            for model in models {
                tx.execute("INSERT OR IGNORE INTO native_saved_models(credential_id,name) VALUES(?1,?2)",params![id,model])?;
            }
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs,time::{SystemTime,UNIX_EPOCH}};

    #[test]
    fn restore_is_validated_atomic_and_non_overwriting()->Result<(),Box<dyn std::error::Error>> {
        let dir=std::env::temp_dir().join(format!("ntk-transfer-core-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()));
        fs::create_dir(&dir)?;
        let file=dir.join("ntk-native-preview.sqlite");
        let workspace=Projects::open_preview(&file)?;
        let mut invalid=Document::sample();
        invalid.keys[0].project_id=Some(333);
        let pretend_protected=&b"only opaque synthetic test bytes"[..];
        assert!(workspace.restore_transfer(&invalid,&[pretend_protected]).is_err());
        assert!(workspace.transfer_empty()?);
        workspace.0.execute_batch("CREATE TEMP TRIGGER inject_failure BEFORE INSERT ON native_saved_models BEGIN SELECT RAISE(ABORT,'synthetic transaction failure'); END;")?;
        let mut valid=Document::sample();
        valid.quota_snapshots.push(crate::quota::Snapshot{credential_id:7,time_unix_ms:1735689643257,health:"Fixture".into(),metrics:vec![crate::quota::Metric{label:"Balance".into(),scope:"Key".into(),unit:"USD".into(),used:None,limit:None,remaining:Some(-1.0),reset_unix_ms:None}],source:"Fixture".into(),note:"".into()});
        assert!(workspace.restore_transfer(&valid,&[pretend_protected]).is_err());
        assert!(workspace.transfer_empty()?);
        assert_eq!(workspace.appearance()?,"system");
        workspace.0.execute_batch("DROP TRIGGER inject_failure;")?;
        workspace.restore_transfer(&valid,&[pretend_protected])?;
        assert!(workspace.restore_transfer(&valid,&[pretend_protected]).is_err());
        let (out,keys)=workspace.export_transfer()?;
        assert_eq!(out.appearance,"dark");
        assert_eq!(out.projects[0].id,17);
        assert_eq!(out.history[0].credential_id,Some(7));
        assert_eq!(out.models[0].name,"sample-model"); assert_eq!(out.quota_snapshots,valid.quota_snapshots);
        assert_eq!(keys[0].project_id,Some(17));
        assert!(keys[0].sealed==pretend_protected);
        drop(workspace);
        fs::remove_file(file)?;
        fs::remove_dir(dir)?;
        Ok(())
    }
}
