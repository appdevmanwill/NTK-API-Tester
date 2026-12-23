use crate::{Projects,ProjectError};
use rusqlite::{Connection,params};
use serde::{Deserialize,Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Metric {
    pub label:String, pub scope:String, pub unit:String,
    #[serde(default,skip_serializing_if="Option::is_none")] pub used:Option<f64>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub limit:Option<f64>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub remaining:Option<f64>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub reset_unix_ms:Option<i64>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Snapshot {
    pub credential_id:i64, pub time_unix_ms:i64, pub health:String,
    pub metrics:Vec<Metric>, pub source:String, pub note:String,
}
fn safe(s:&str,max:usize,empty:bool)->bool {
    (empty || !s.trim().is_empty()) && s.chars().count()<=max && !s.chars().any(char::is_control)
}
fn timestamp(v:i64)->bool {(0..=253402300799999).contains(&v)}
impl Snapshot {
    pub fn validate(&self)->bool {
        self.credential_id>0 && self.credential_id<=i32::MAX as i64 && timestamp(self.time_unix_ms)
        && safe(&self.health,160,false) && safe(&self.source,160,false) && safe(&self.note,500,true)
        && self.metrics.len()<=16 && self.metrics.iter().all(|m|
            safe(&m.label,100,false) && safe(&m.scope,100,false) && safe(&m.unit,32,false)
            && [m.used,m.limit].iter().flatten().all(|x|x.is_finite() && *x>=0.0) && m.remaining.is_none_or(f64::is_finite)
            && (m.used.is_some() || m.limit.is_some() || m.remaining.is_some() || m.reset_unix_ms.is_some())
            && m.reset_unix_ms.is_none_or(timestamp))
    }
}
pub(crate) fn migrate(conn:&Connection)->rusqlite::Result<()> {
    conn.execute_batch("CREATE TABLE IF NOT EXISTS native_quota_snapshots(
        id INTEGER PRIMARY KEY AUTOINCREMENT, credential_id INTEGER NOT NULL,
        time_ms INTEGER NOT NULL, health TEXT NOT NULL, source TEXT NOT NULL,note TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS native_quota_by_key ON native_quota_snapshots(credential_id,id DESC);
        CREATE TABLE IF NOT EXISTS native_quota_metrics(
        snapshot_id INTEGER NOT NULL, position INTEGER NOT NULL,label TEXT NOT NULL,scope TEXT NOT NULL,
        unit TEXT NOT NULL,used REAL,limit_value REAL,remaining REAL,reset_ms INTEGER,
        PRIMARY KEY(snapshot_id,position));")
}
pub(crate) fn insert(conn:&Connection,s:&Snapshot)->Result<(),ProjectError> {
    if !s.validate(){return Err(ProjectError::Invalid("Invalid quota snapshot."));}
    conn.execute("INSERT INTO native_quota_snapshots(credential_id,time_ms,health,source,note) VALUES(?1,?2,?3,?4,?5)",
        params![s.credential_id,s.time_unix_ms,s.health,s.source,s.note])?;
    let id=conn.last_insert_rowid();
    for (idx,m) in s.metrics.iter().enumerate(){
        conn.execute("INSERT INTO native_quota_metrics(snapshot_id,position,label,scope,unit,used,limit_value,remaining,reset_ms) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![id,idx as i64,m.label,m.scope,m.unit,m.used,m.limit,m.remaining,m.reset_unix_ms])?;
    }
    Ok(())
}
pub(crate) fn snapshots(conn:&Connection)->Result<Vec<Snapshot>,ProjectError>{
    let rows=conn.prepare("SELECT s.id,s.credential_id,s.time_ms,s.health,s.source,s.note FROM native_quota_snapshots s JOIN native_vault k ON k.id=s.credential_id ORDER BY s.id ASC LIMIT 10001")?
        .query_map([],|r|Ok((r.get::<_,i64>(0)?,Snapshot{credential_id:r.get(1)?,time_unix_ms:r.get(2)?,health:r.get(3)?,source:r.get(4)?,note:r.get(5)?,metrics:vec![]})))?
        .collect::<Result<Vec<_>,_>>()?;
    let mut query=conn.prepare("SELECT label,scope,unit,used,limit_value,remaining,reset_ms FROM native_quota_metrics WHERE snapshot_id=?1 ORDER BY position")?;
    let mut result=Vec::with_capacity(rows.len());
    for (id,mut s) in rows {
        s.metrics=query.query_map([id],|r|Ok(Metric{label:r.get(0)?,scope:r.get(1)?,unit:r.get(2)?,used:r.get(3)?,limit:r.get(4)?,remaining:r.get(5)?,reset_unix_ms:r.get(6)?}))?.collect::<Result<Vec<_>,_>>()?;
        result.push(s);
    }
    Ok(result)
}
impl Projects {
    pub fn quota_history(&self)->Result<Vec<Snapshot>,ProjectError>{snapshots(&self.0)}
    pub fn record_quota(&self,s:&Snapshot)->Result<(),ProjectError>{
        let tx=self.0.unchecked_transaction()?;
        if !tx.query_row("SELECT EXISTS(SELECT 1 FROM native_vault WHERE id=?1)",[s.credential_id],|r|r.get::<_,bool>(0))?{
            return Err(ProjectError::Invalid("Saved key no longer exists."));
        }
        insert(&tx,s)?;
        // Bound local observations. Keep newest 10,000 checks, not raw provider responses.
        tx.execute("DELETE FROM native_quota_snapshots WHERE id IN (SELECT id FROM native_quota_snapshots ORDER BY id DESC LIMIT -1 OFFSET 10000)",[])?;
        tx.execute("DELETE FROM native_quota_metrics WHERE snapshot_id NOT IN (SELECT id FROM native_quota_snapshots)",[])?;
        tx.commit()?; Ok(())
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn additive_legacy_workspace_migration()->Result<(),Box<dyn std::error::Error>>{
        let dir=std::env::temp_dir().join(format!("ntk-quota-upgrade-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos()));
        std::fs::create_dir(&dir)?;
        let file=dir.join("ntk-native-preview.sqlite");
        let old=Projects::open_preview(&file)?;
        old.add("Existing project","Existing description")?;
        old.save_protected_key("Groq","Existing key",b"opaque fixture")?;
        old.record_practice("Connection works")?;
        old.set_dark_mode(true)?;
        old.0.execute_batch("DROP TABLE native_quota_metrics; DROP TABLE native_quota_snapshots;")?;
        drop(old);
        let upgraded=Projects::open_preview(&file)?;
        assert_eq!(upgraded.list()?[0].name,"Existing project");
        assert_eq!(upgraded.vault_list()?[0].label,"Existing key");
        assert_eq!(upgraded.practice_count()?,1); assert!(upgraded.dark_mode()?);
        assert!(upgraded.quota_history()?.is_empty());
        drop(upgraded);std::fs::remove_file(file)?;std::fs::remove_dir(dir)?;
        Ok(())
    }
    #[test]
    fn rejects_invalid_numbers_and_preserves_unknown(){
        let mut s=Snapshot{credential_id:1,time_unix_ms:1700000000000,health:"Authenticated".into(),source:"Fixture".into(),note:"".into(),metrics:vec![Metric{label:"Spend".into(),scope:"Key".into(),unit:"USD".into(),used:Some(0.0),limit:None,remaining:None,reset_unix_ms:None}]};
        assert!(s.validate());
        s.metrics[0].used=Some(f64::NAN); assert!(!s.validate());
        s.metrics[0].used=None; assert!(!s.validate());
        s.metrics[0].remaining=Some(0.0); assert!(s.validate());
    }
}