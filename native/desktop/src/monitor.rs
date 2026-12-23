use ntk_tester_core::{Projects,VaultEntry,quota::{Metric,Snapshot}};
use slint::{ModelRc,VecModel};
use crate::{MonitorRow,QuotaRow,TesterPreview,local_time,countdown,number,quota};

#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum Tone{Good=0,Attention=1,Reached=2,Unknown=3}
struct KeyView<'a>{key:&'a VaultEntry,latest:Option<&'a Snapshot>,metrics:Vec<(&'a Snapshot,&'a Metric,bool)>,tone:Tone,status:&'static str,primary:Option<usize>}
fn actual_allowance(m:&Metric)->bool{m.remaining.is_some()&&!m.scope.contains("reported amount")&&m.unit!="time"}
fn rank(m:&Metric)->i32{
    if m.remaining.is_some_and(|n|n<=0.0){return 0}
    if m.remaining.zip(m.limit).is_some_and(|(r,l)|l>0.0&&r/l<=0.2){return 1}
    if m.label=="Free-model daily requests"{return 2}
    if m.label=="Effective enforced budget"{return 3}
    if m.label.contains("per day"){return 4}
    if m.label.contains("available")||m.label.contains("balance"){return 5}
    6
}
fn view<'a>(key:&'a VaultEntry,history:&'a [Snapshot],now:i64)->KeyView<'a>{
    let latest=history.iter().rev().find(|s|s.credential_id==key.id);
    let mut seen=std::collections::HashSet::new();
    let mut metrics=vec![];
    for s in history.iter().rev().filter(|s|s.credential_id==key.id){
        for m in &s.metrics{
            if !seen.insert((&m.label,&m.scope,&m.unit)){continue}
            let stale=latest.is_none_or(|last|last.time_unix_ms!=s.time_unix_ms) || now.saturating_sub(s.time_unix_ms)>300_000 || m.reset_unix_ms.is_some_and(|t|t<=now);
            metrics.push((s,m,stale));
        }
    }
    let primary=metrics.iter().enumerate().filter(|(_,(_,m,_))|actual_allowance(m)).min_by_key(|(_,(_,m,stale))|(*stale,rank(m))).map(|(i,_)|i);
    // A metadata response is not evidence of generation access. Only the observed scope can be available/depleted.
    let health_ok=latest.is_some_and(|s|s.health.starts_with("Key authenticated")||s.health.starts_with("Model metadata accepted")||s.health.starts_with("Balance metadata accepted"));
    let fresh=latest.is_some_and(|s|now.saturating_sub(s.time_unix_ms)<=300_000);
    let (tone,status)=if latest.is_none(){(Tone::Unknown,"Not checked")}
        else if latest.is_some_and(|s|s.health.contains("expiry passed")||s.health.contains("expiry within")){(Tone::Attention,"Reported expiry")}
        else if !fresh{(Tone::Attention,"Stale observation")}
        else if !health_ok && !latest.is_some_and(|s|s.health.starts_with("Catalog returned")){(Tone::Attention,"Needs attention")}
        else if let Some(i)=primary{
            let (_,metric,stale)=metrics[i];
            if stale{(Tone::Attention,"Stale allowance")}
            else if metric.remaining.is_some_and(|x|x<=0.0){(Tone::Reached,"Limit reached (scope)")}
            else if metric.remaining.zip(metric.limit).is_some_and(|(r,l)|l>0.0 && r/l<=0.2){(Tone::Attention,"Low allowance (scope)")}
            else{(Tone::Good,"Reported allowance")}
        }else{(Tone::Unknown,"Quota unknown")};
    KeyView{key,latest,metrics,tone,status,primary}
}
fn short_health(v:Option<&Snapshot>)->String{
    match v{
        None=>"Not checked".into(),
        Some(s) if s.health.contains("expiry passed")=>"Reported key expiry passed".into(),
        Some(s) if s.health.contains("expiry within")=>"Key authenticated; expiry soon".into(),
        Some(s) if s.health.starts_with("Key authenticated")=>"Key authenticated".into(),
        Some(s) if s.health.starts_with("Model metadata accepted")=>"Metadata accepted".into(),
        Some(s) if s.health.starts_with("Balance metadata accepted")=>"Balance metadata accepted".into(),
        Some(s) if s.health.starts_with("Catalog returned")=>"Catalog reached; auth unknown".into(),
        Some(s) if s.health.contains("timed out")||s.health.contains("connect")=>"Could not refresh".into(),
        Some(s) if s.health.contains("Rate limited")=>"Rate limited".into(),
        Some(s) if s.health.contains("Key rejected")=>"Key rejected".into(),
        Some(s) if s.health.contains("Access denied")=>"Access denied".into(),
        Some(_)=>"Check needs attention".into()
    }
}
fn mark(p:&str)->&'static str{
    match crate::providers::Provider::from_name(p).map(|v|v.name()){
        Some("Groq")=>"GQ",Some("Google Gemini")=>"GM",Some("OpenRouter")=>"OR",Some("Airforce")=>"AF",Some("Cohere")=>"CO",Some("NaraRouter")=>"NR",Some("SambaNova")=>"SN",_=>"?"
    }
}
fn trend(s:&Snapshot,m:&Metric,history:&[Snapshot])->String{
    let prior=history.iter().rev().filter(|r|r.credential_id==s.credential_id&&r.time_unix_ms<s.time_unix_ms)
        .find_map(|r|r.metrics.iter().find(|v|v.label==m.label&&v.scope==m.scope&&v.unit==m.unit).map(|v|(r,v)));
    let Some((p,v))=prior else{return "No earlier comparable observation.".into()};
    if m.reset_unix_ms!=v.reset_unix_ms && (m.reset_unix_ms.is_some()||v.reset_unix_ms.is_some()){
        return format!("Earlier observation {} was a different reset window; no change computed.",local_time(p.time_unix_ms))
    }
    if let Some((current,previous))=m.remaining.zip(v.remaining){
        let change=current-previous;
        return format!("Since {}: remaining {} {} {} (previous {}).",local_time(p.time_unix_ms),if change>0.0{"increased by"}else if change<0.0{"decreased by"}else{"unchanged,"},number(Some(change.abs())),m.unit,number(Some(previous)))
    }
    if let Some((current,previous))=m.used.zip(v.used){
        let change=current-previous;
        return format!("Since {}: used {} {} {} (previous {}).",local_time(p.time_unix_ms),if change>0.0{"increased by"}else if change<0.0{"decreased by"}else{"unchanged,"},number(Some(change.abs())),m.unit,number(Some(previous)))
    }
    format!("Earlier comparable reading {} lacked matching values.",local_time(p.time_unix_ms))
}
fn progress(m:&Metric)->Option<f32>{m.remaining.zip(m.limit).filter(|(_,l)|*l>0.0).map(|(r,l)|(r/l).clamp(0.0,1.0) as f32)}
fn percent(m:&Metric,stale:bool)->String{progress(m).map(|x|format!("{:.1}% remaining{}",x*100.0,if stale{" (last known)"}else{""})).unwrap_or_else(||"Percent not reported".into())}
fn filter_matches(v:&KeyView,query:&str,filter:&str)->bool{
    let text=format!("{} {}",v.key.label,v.key.provider).to_lowercase();
    text.contains(&query.trim().to_lowercase()) && match filter{
        "Allowance available"=>v.tone==Tone::Good,
        "Needs attention"=>matches!(v.tone,Tone::Attention|Tone::Reached),
        "Quota unknown"=>v.tone==Tone::Unknown,
        "Limit reached"=>v.tone==Tone::Reached,
        _=>true
    }
}
pub fn sync(ui:&TesterPreview,store:&Projects)->Result<(),ntk_tester_core::ProjectError>{
    let history=store.quota_history()?;let keys=store.vault_list()?;let now=quota::now();
    let views:Vec<_>=keys.iter().map(|k|view(k,&history,now)).collect();
    ui.set_monitor_total(views.len() as i32);
    ui.set_monitor_good(views.iter().filter(|v|v.tone==Tone::Good).count() as i32);
    ui.set_monitor_attention(views.iter().filter(|v|matches!(v.tone,Tone::Attention|Tone::Reached)).count() as i32);
    ui.set_monitor_unknown(views.iter().filter(|v|v.tone==Tone::Unknown).count() as i32);
    let query=ui.get_search_query();let filter=ui.get_monitor_filter();
    let visible:Vec<_>=views.iter().filter(|v|filter_matches(v,query.as_str(),filter.as_str())).collect();
    let rows=visible.iter().map(|v|{
        let remaining=v.primary.map(|i|{let (_,m,stale)=v.metrics[i];format!("{} {}{}",number(m.remaining),m.unit,if stale{" (last known)"}else{" left"})}).unwrap_or_else(||"Not available".into());
        MonitorRow{id:v.key.id as i32,name:v.key.label.clone().into(),provider:v.key.provider.clone().into(),mark:mark(&v.key.provider).into(),
            health:short_health(v.latest).into(),status:v.status.into(),tone:v.tone as i32,remaining:remaining.into(),
            percent:v.primary.map(|i|{let (_,m,stale)=v.metrics[i];percent(m,stale)}).unwrap_or_else(||"Percent unavailable".into()).into(),
            reset:v.primary.and_then(|i|v.metrics[i].1.reset_unix_ms).map(|t|format!("Reset: {}",countdown(t,now))).unwrap_or_else(||"Reset not reported".into()).into(),
            progress:v.primary.and_then(|i|progress(v.metrics[i].1)).unwrap_or(-1.0),
            checked:v.latest.map(|s|format!("Checked {}",local_time(s.time_unix_ms))).unwrap_or_else(||"Not checked yet".into()).into()}
    }).collect::<Vec<_>>();
    let selected=ui.get_selected_id();
    let current=visible.iter().find(|v|v.key.id==i64::from(selected)).copied().or_else(||visible.first().copied());
    ui.set_monitor_rows(ModelRc::new(VecModel::from(rows)));
    if let Some(v)=current{
        ui.set_selected_id(v.key.id as i32);ui.set_selected_name(v.key.label.clone().into());ui.set_selected_provider(v.key.provider.clone().into());ui.set_selected_mark(mark(&v.key.provider).into());
        ui.set_selected_supported(crate::providers::Provider::from_name(&v.key.provider).is_some());
        ui.set_selected_health(short_health(v.latest).into());ui.set_selected_status(v.status.into());ui.set_selected_tone(v.tone as i32);
        ui.set_selected_checked(v.latest.map(|s|local_time(s.time_unix_ms)).unwrap_or_else(||"Not checked yet".into()).into());
        ui.set_selected_note(v.latest.map(|s|format!("{} • {}",s.health,s.note)).unwrap_or_else(||"Refresh this key to ask its provider for available metadata. No model generation.".into()).into());
        if let Some(i)=v.primary{
            let (s,m,stale)=v.metrics[i];
            ui.set_selected_metric(m.label.clone().into());ui.set_selected_scope(m.scope.clone().into());ui.set_selected_remaining(number(m.remaining).into());ui.set_selected_unit(format!("{}{}",m.unit,if stale{" · last known"}else{" left"}).into());
            ui.set_selected_progress(progress(m).unwrap_or(-1.0));ui.set_selected_percent(percent(m,stale).into());
            ui.set_selected_used(format!("Used: {}     Limit: {}",number(m.used),number(m.limit)).into());
            ui.set_selected_reset(m.reset_unix_ms.map(local_time).unwrap_or_else(||"Not reported".into()).into());
            ui.set_selected_countdown(m.reset_unix_ms.map(|t|countdown(t,now)).unwrap_or_else(||"No known countdown".into()).into());
            ui.set_selected_trend(trend(s,m,&history).into());
            ui.set_selected_observed(format!("{} observed {}",if stale{"Last known (stale)"}else{"Provider snapshot"},local_time(s.time_unix_ms)).into());
        }else{
            ui.set_selected_metric("Remaining allowance".into());ui.set_selected_scope("Provider did not report a remaining value.".into());ui.set_selected_remaining("Not available".into());ui.set_selected_unit("".into());ui.set_selected_progress(-1.0);ui.set_selected_percent("Percent unavailable".into());ui.set_selected_used("Used and limit: see reported metrics, if any.".into());ui.set_selected_reset("Not reported".into());ui.set_selected_countdown("No known countdown".into());ui.set_selected_trend("No comparable allowance observation.".into());ui.set_selected_observed("Unknown is not zero.".into());
        }
        let detail=v.metrics.iter().map(|(s,m,stale)|QuotaRow{title:m.label.clone().into(),detail:format!("{}\n{} observed {}\n{}",crate::metric_text(m,now),if *stale{"Last known (stale)"}else{"Snapshot"},local_time(s.time_unix_ms),trend(s,m,&history)).into()}).collect::<Vec<_>>();
        ui.set_selected_metrics(ModelRc::new(VecModel::from(detail)));
        let timeline=history.iter().rev().filter(|s|s.credential_id==v.key.id).take(100).map(|s|QuotaRow{title:local_time(s.time_unix_ms).into(),detail:if s.metrics.is_empty(){format!("{} · No quota reported",s.health).into()}else{format!("{}\n{}",s.health,s.metrics.iter().map(|m|format!("{}: {} remaining {}",m.label,number(m.remaining),m.unit)).collect::<Vec<_>>().join("; ")).into()}}).collect::<Vec<_>>();
        ui.set_selected_history(ModelRc::new(VecModel::from(timeline)));
    }else{ui.set_selected_id(-1);ui.set_compact_detail(false);ui.set_selected_metrics(ModelRc::new(VecModel::default()));ui.set_selected_history(ModelRc::new(VecModel::default()));}
    Ok(())
}
pub fn duplicate(store:&Projects,provider:&str,label:&str,secret:&str,exclude:Option<i64>)->Result<Option<&'static str>,String>{
    for existing in store.vault_list().map_err(|e|e.to_string())?{
        if exclude==Some(existing.id){continue}
        if existing.provider.eq_ignore_ascii_case(provider)&&existing.label.trim().eq_ignore_ascii_case(label.trim()){
            return Ok(Some("That label is already used for this provider. Choose a different label."))
        }
        if !secret.is_empty(){
            let (_,blob)=store.protected_key(existing.id).map_err(|e|e.to_string())?;
            let key=crate::vault::unprotect(&blob).map_err(|_|"An existing saved secret could not be unlocked to check duplicates. Restore the valid workspace or remove the inaccessible entry first.".to_owned())?;
            if key.as_slice()==secret.as_bytes(){return Ok(Some("This exact secret is already saved. Select the existing key instead."))}
        }
    }
    Ok(None)
}
#[cfg(test)]
mod tests{
    use super::*;
    fn key()->VaultEntry{VaultEntry{id:1,provider:"OpenRouter".into(),label:"Example".into(),project_title:None}}
    fn snap(now:i64,health:&str,remain:Option<f64>,limit:Option<f64>,reset:Option<i64>)->Snapshot{
        Snapshot{credential_id:1,time_unix_ms:now,health:health.into(),metrics:vec![Metric{label:"Free-model daily requests".into(),scope:"Account policy".into(),unit:"requests".into(),used:None,limit,remaining:remain,reset_unix_ms:reset}],source:"Fixture".into(),note:"".into()}
    }
    #[test]fn scope_aware_status_and_filter(){
        let now=1700000000000;let k=key();
        assert_eq!(view(&k,&[],now).tone,Tone::Unknown);
        let good=vec![snap(now,"Key authenticated",Some(37.0),Some(50.0),Some(now+60000))];assert_eq!(view(&k,&good,now).tone,Tone::Good);
        assert!(filter_matches(&view(&k,&good,now),"router","Allowance available"));
        let low=vec![snap(now,"Key authenticated",Some(4.0),Some(50.0),Some(now+60000))];assert_eq!(view(&k,&low,now).tone,Tone::Attention);
        let reached=vec![snap(now,"Key authenticated",Some(0.0),Some(50.0),Some(now+60000))];assert_eq!(view(&k,&reached,now).tone,Tone::Reached);
        assert_eq!(view(&k,&reached,now+100000).tone,Tone::Attention);
        let denied=vec![snap(now,"Connection timed out",Some(37.0),Some(50.0),Some(now+60000))];assert_eq!(view(&k,&denied,now).tone,Tone::Attention);
    }
    #[test]fn mixed_workspace_exhaustion_and_free_allowance(){
        let now=1700000000000;let k=key();let mut s=snap(now,"Key authenticated",Some(37.0),Some(50.0),Some(now+60000));
        s.metrics.push(Metric{label:"Effective enforced budget".into(),scope:"Workspace budget".into(),unit:"USD".into(),used:Some(12.0),limit:Some(10.0),remaining:Some(-2.0),reset_unix_ms:Some(now+60000)});
        let h=vec![s];let v=view(&k,&h,now);
        assert_eq!(v.tone,Tone::Reached);assert_eq!(v.metrics[v.primary.unwrap()].1.scope,"Workspace budget");
        assert_eq!(v.metrics.iter().find(|(_,m,_)|m.label=="Free-model daily requests").unwrap().1.remaining,Some(37.0));
        assert_eq!(short_health(v.latest),"Key authenticated");assert_eq!(view(&k,&h,now+500000).tone,Tone::Attention);
        let unknown=vec![snap(now,"Model metadata accepted",None,None,None)];assert_eq!(view(&k,&unknown,now).tone,Tone::Unknown);
        // Distinct saved keys with the same shared account allowance remain separate observations.
        let k2=VaultEntry{id:2,provider:"Groq".into(),label:"Another key".into(),project_title:None};
        let mut shared=h[0].clone();shared.credential_id=2;
        let all=[h[0].clone(),shared];let a=view(&k,&all,now);let b=view(&k2,&all,now);
        assert_eq!(a.metrics.len(),2);assert_eq!(b.metrics.len(),2);
        assert_eq!(a.metrics[a.primary.unwrap()].1.remaining,b.metrics[b.primary.unwrap()].1.remaining);
    }    #[test]fn compares_only_matching_window(){
        let now=1700000000000;let first=snap(now-1000,"Key authenticated",Some(40.0),Some(50.0),Some(now+10000));
        let second=snap(now,"Key authenticated",Some(37.0),Some(50.0),Some(now+10000));
        assert!(trend(&second,&second.metrics[0],&[first.clone(),second.clone()]).contains("decreased by 3"));
        let next=snap(now,"Key authenticated",Some(49.0),Some(50.0),Some(now+20000));
        assert!(trend(&next,&next.metrics[0],&[first,next.clone()]).contains("different reset window"));
    }
}
