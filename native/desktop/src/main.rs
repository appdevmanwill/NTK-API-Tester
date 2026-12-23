use std::{cell::RefCell, env, fs, path::PathBuf, rc::Rc};
use zeroize::Zeroizing;
use ntk_tester_core::Projects;
use slint::{Model, ModelRc, SharedString, VecModel};
mod providers;
mod quota;
mod vault;
mod backup;

slint::slint! {
    export { TesterPreview, KeyRow, ProviderRow, QuotaRow } from "src/workspace.slint";
}

fn sync_list(ui: &TesterPreview, projects: &Projects) -> Result<(), ntk_tester_core::ProjectError> {
    let rows = projects.list()?.into_iter().map(|p| {
        if p.description.is_empty() { p.name.into() }
        else { SharedString::from(format!("{} — {}", p.name, p.description)) }
    }).collect::<Vec<_>>();
    ui.set_projects(ModelRc::new(VecModel::from(rows)));
    let history = projects.connection_history()?.into_iter().chain(projects.practice_history()?)
        .map(SharedString::from).collect::<Vec<_>>();
    ui.set_history(ModelRc::new(VecModel::from(history)));
    ui.set_practice_count(projects.practice_count()?);
    ui.set_connection_count(projects.connection_count()?);
    ui.set_models(ModelRc::new(VecModel::from(projects.saved_models()?.into_iter().map(SharedString::from).collect::<Vec<_>>())));
    let keys = projects.vault_list()?.into_iter().filter_map(|key| {
        let id = i32::try_from(key.id).ok()?;
        let supported=providers::Provider::from_name(&key.provider).is_some();
        let project=key.project_title.map(|name| format!("  ·  {name}")).unwrap_or_default();
        Some(KeyRow { id, caption: format!("{}  ·  {}{project}",key.label,key.provider).into(), supported })
    }).collect::<Vec<_>>();
    ui.set_keys(ModelRc::new(VecModel::from(keys)));
    sync_quota(ui,projects)?;
    Ok(())
}

fn local_time(ms:i64)->String {
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ms)
        .map(|t|t.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M:%S %Z").to_string())
        .unwrap_or_else(||"Unknown time".into())
}
fn countdown(ms:i64, now:i64)->String{
    let seconds=(ms-now).max(0)/1000;
    if ms<=now {"reset passed; refresh to confirm".into()}
    else if seconds>=86400 {format!("{}d {}h {}m",seconds/86400,(seconds%86400)/3600,(seconds%3600)/60)}
    else if seconds>=3600 {format!("{}h {}m",seconds/3600,(seconds%3600)/60)}
    else {format!("{}m {}s",seconds/60,seconds%60)}
}
fn number(n:Option<f64>)->String{
    n.map(|x|{if x.fract()==0.0{format!("{x:.0}")}else{format!("{x:.8}").trim_end_matches('0').to_owned()}}).unwrap_or_else(||"Not reported".into())
}
fn metric_text(m:&ntk_tester_core::quota::Metric,now:i64)->String{
    let base=if m.scope.contains("reported amount"){format!("{} | Reported amount: {} {}",m.scope,number(m.remaining),m.unit)}else{format!("{} | Used: {} | Limit: {} | Remaining: {} {}{}",m.scope,number(m.used),number(m.limit),number(m.remaining),m.unit,
        if m.remaining.is_some_and(|x|x<=0.0){" — reported depleted for this scope"}else{""})};
    let reset=m.reset_unix_ms.map(|v|format!("Reset: {} ({})",local_time(v),countdown(v,now))).unwrap_or_else(||"Reset: Not reported".into());
    format!("{base}\n{reset}")
}
fn sync_quota(ui:&TesterPreview,store:&Projects)->Result<(),ntk_tester_core::ProjectError>{
    let history=store.quota_history()?;
    let keys=store.vault_list()?;
    let now=quota::now();
    let mut summaries=vec![];let mut rows=vec![];let mut observations=vec![];
    let mut latest_refresh=0;
    for key in &keys{
        let caption=format!("{} — {}",key.label,key.provider);
        let latest=history.iter().rev().find(|s|s.credential_id==key.id);
        if let Some(last)=latest {
            latest_refresh=latest_refresh.max(last.time_unix_ms);
            let quota_status=if last.metrics.is_empty(){"Quota not reported by latest check".into()}else{
                let exhausted=last.metrics.iter().filter(|m|!m.scope.contains("reported amount")&&m.remaining.is_some_and(|x|x<=0.0)).map(|m|m.label.as_str()).collect::<Vec<_>>();
                if exhausted.is_empty(){format!("{} reported metric(s)",last.metrics.len())}else{format!("Reported depleted scope(s): {}",exhausted.join(", "))}
            };
            let aged=if now.saturating_sub(last.time_unix_ms)>300_000{" — old snapshot"}else{""};
            let summary=format!("{} | Last check: {}{aged}\n{quota_status}",last.health,local_time(last.time_unix_ms));
            summaries.push(QuotaRow{title:caption.clone().into(),detail:summary.clone().into()});
            let note=format!("{}\n{} | {}",summary,last.source,last.note);
            rows.push(QuotaRow{title:caption.clone().into(),detail:note.into()});
            let mut seen=std::collections::HashSet::new();
            let mut any=false;
            for s in history.iter().rev().filter(|s|s.credential_id==key.id){
                for m in &s.metrics{
                    let identity=(&m.label,&m.scope,&m.unit);
                    if !seen.insert(identity){continue}
                    any=true;
                    let stale=s.time_unix_ms!=last.time_unix_ms || now.saturating_sub(s.time_unix_ms)>300_000 || m.reset_unix_ms.is_some_and(|t|t<=now);
                    let detail=format!("{}\n{} observed {} — {}",metric_text(m,now),if stale{"Last known (stale)"}else{"Snapshot"},local_time(s.time_unix_ms),s.source);
                    rows.push(QuotaRow{title:format!("{} · {}",key.label,m.label).into(),detail:detail.into()});
                }
            }
            if !any{rows.push(QuotaRow{title:format!("{} · Quota unavailable",key.label).into(),detail:"Provider did not report quota data. Unknown is not zero. See provider dashboard.".into()});}
        } else {
            summaries.push(QuotaRow{title:caption.clone().into(),detail:"Not checked yet — health and quota unknown.".into()});
            rows.push(QuotaRow{title:caption.into(),detail:"Not checked yet — refresh this key to retrieve available metadata and quota.".into()});
        }
    }
    for s in history.iter().rev().take(300){
        if let Some(k)=keys.iter().find(|k|k.id==s.credential_id){
            let caption=format!("{} — {} · {}",k.label,k.provider,local_time(s.time_unix_ms));
            let detail=if s.metrics.is_empty(){format!("{} | Quota not reported. {}",s.health,s.note)}else{
                format!("{} | {} reported metric(s). {}",s.health,s.metrics.len(),s.metrics.iter().map(|m|format!("{}: used {}, remaining {} {}",m.label,number(m.used),number(m.remaining),m.unit)).collect::<Vec<_>>().join("; "))
            };
            observations.push(QuotaRow{title:caption.into(),detail:detail.into()});
        }
    }
    ui.set_quota_summary(ModelRc::new(VecModel::from(summaries)));
    ui.set_quota_rows(ModelRc::new(VecModel::from(rows)));
    ui.set_quota_history(ModelRc::new(VecModel::from(observations)));
    ui.set_last_refresh(if latest_refresh>0 {format!("Most recent check: {}",local_time(latest_refresh)).into()} else {"No live health/quota checks yet.".into()});
    Ok(())
}

fn start_checks(ui:&TesterPreview,path:PathBuf,ids:Vec<i64>,cancel:std::sync::Arc<std::sync::atomic::AtomicBool>){
    use std::sync::atomic::Ordering;
    if ui.get_busy() || ui.get_transfer_busy() || ids.is_empty(){return}
    cancel.store(false,Ordering::Relaxed);
    ui.set_busy(true);
    ui.set_live_result(format!("Checking {} key(s); no model generation.",ids.len()).into());
    let weak=ui.as_weak();
    std::thread::spawn(move||{
        let total=ids.len(); let mut checked=0;let mut failures=0;
        if let Ok(store)=Projects::open_preview(&path) {
            for id in ids {
                if cancel.load(Ordering::Relaxed){break}
                let Ok((name,sealed))=store.protected_key(id) else {failures+=1;continue};
                let Some(provider)=providers::Provider::from_name(&name) else {failures+=1;continue};
                let result=match vault::unprotect(&sealed){
                    Ok(key)=>match std::str::from_utf8(&key){Ok(secret)=>providers::check(provider,secret),Err(_)=>providers::Check::status("Stored key is invalid.")},
                    Err(_)=>providers::Check::status("Device could not unlock this key.")
                };
                let s=ntk_tester_core::quota::Snapshot{credential_id:id,time_unix_ms:quota::now(),health:result.result.into(),source:result.source.into(),note:result.note.into(),metrics:result.metrics};
                if store.record_key_connection(id,provider.name(),result.result,&result.models).and_then(|_|store.record_quota(&s)).is_err(){failures+=1}
                checked+=1;
                let weak=weak.clone();
                let progress=format!("Checked {checked}/{total} — {}: {}",provider.name(),result.result);
                let _=slint::invoke_from_event_loop(move||if let Some(ui)=weak.upgrade(){ui.set_live_result(progress.into());});
            }
        }else{failures=total;}
        let stopped=cancel.load(Ordering::Relaxed);
        let _=slint::invoke_from_event_loop(move||{
            if let Some(ui)=weak.upgrade(){
                let refreshed=Projects::open_preview(&path).and_then(|s|sync_list(&ui,&s)).is_ok();
                ui.set_busy(false);
                ui.set_live_result(format!("{} {checked}/{total} checks. {}{} View Usage for quota and unknown values.",if stopped{"Stopped after"}else{"Finished"},if failures>0{"Some results could not be saved. "}else{""},if refreshed{""}else{"Reopen to refresh workspace."}).into());
            }
        });
    });
}
fn update_appearance(ui:&TesterPreview, db:&Projects)->Result<(),ntk_tester_core::ProjectError>{
    let mode=db.appearance()?;
    ui.set_appearance(mode.clone().into());
    Ok(())
}

fn setup_backup(ui: &TesterPreview, path: PathBuf, store: Rc<Projects>) {
    let selected = Rc::new(RefCell::new(None::<Zeroizing<Vec<u8>>>));
    let weak=ui.as_weak();
    let database=path.clone();
    ui.on_create_backup(move |plain,confirm,password,duplicate| {
        let Some(ui)=weak.upgrade() else{return;};
        if ui.get_transfer_busy() || ui.get_busy() {return;}
        if plain && !confirm {ui.set_backup_status("Confirm that you want a readable backup before saving.".into());return;}
        if !plain && (password!=duplicate || password.chars().count()<12 || password.len()>256 || password.chars().any(char::is_control)){
            ui.set_backup_status("Use matching passphrases of at least 12 characters (maximum 256 UTF-8 bytes).".into());return;
        }
        let password=if plain {None} else {Some(Zeroizing::new(password.to_string()))};
        let chosen=match backup::choose_file(true) {
            Ok(Some(path))=>path,Ok(None)=>return,Err(e)=>{ui.set_backup_status(e.into());return;}
        };
        let dst=if chosen.extension().and_then(|e|e.to_str()).is_some_and(|e|e.eq_ignore_ascii_case("ntkbackup")){chosen}else{chosen.with_extension("ntkbackup")};
        let database=database.clone();
        let weak=weak.clone();
        ui.set_transfer_busy(true);
        std::thread::spawn(move||{
            let result=(||->Result<(),String>{
                let db=Projects::open_preview(&database).map_err(|e|e.to_string())?;
                let document=backup::snapshot(&db)?;
                let bytes=backup::encode(&document,password.as_deref().map(String::as_str))?;
                backup::write_file(&dst,&bytes).map_err(str::to_owned)
            })();
            let _=slint::invoke_from_event_loop(move||{
                if let Some(ui)=weak.upgrade(){
                    ui.set_transfer_busy(false);
                    ui.set_backup_status(result.map(|_|(if plain {"Unencrypted backup saved. Keep that file private."} else {"Encrypted backup saved. Keep the passphrase separately."}).to_owned()).unwrap_or_else(|e|e).into());
                }
            });
        });
    });
    let weak=ui.as_weak();
    let selected_open=selected.clone();
    ui.on_open_backup(move||{
        let Some(ui)=weak.upgrade() else{return;};
        if ui.get_transfer_busy() || ui.get_busy(){return;}
        match store.transfer_empty() {
            Ok(true)=>{},
            Ok(false)=>{ui.set_backup_status("Restore requires an empty workspace. Your existing work was not changed.".into());return;},
            Err(e)=>{ui.set_backup_status(e.to_string().into());return;}
        }
        let path=match backup::choose_file(false) {
            Ok(Some(p))=>p,Ok(None)=>return,Err(e)=>{ui.set_backup_status(e.into());return;}
        };
        match backup::read_file(&path).and_then(|bytes|Ok((backup::is_plain(&bytes)?,bytes))){
            Ok((plain,bytes))=>{
                *selected_open.borrow_mut()=Some(bytes);
                ui.set_backup_status("".into());
                ui.set_restore_stage(if plain {2}else{1});
            }
            Err(e)=>ui.set_backup_status(e.into()),
        }
    });
    let weak=ui.as_weak();
    let selected_import=selected.clone();
    ui.on_restore_backup(move|password,confirm_plain|{
        let Some(ui)=weak.upgrade() else{return;};
        if ui.get_transfer_busy() || ui.get_busy(){return;}
        let mut borrow=selected_import.borrow_mut();
        let Some(bytes)=borrow.as_ref() else{return;};
        let Ok(plain)=backup::is_plain(bytes) else{return;};
        if plain!=confirm_plain {return;}
        let bytes=borrow.take().expect("choice already checked");
        let password=Zeroizing::new(password.to_string());
        let path=path.clone();
        let weak=weak.clone();
        ui.set_transfer_busy(true);
        std::thread::spawn(move||{
            let result=(||->Result<usize,String>{
                let document=backup::decode(&bytes,if plain {None}else{Some(password.as_str())})?;
                let db=Projects::open_preview(&path).map_err(|e|e.to_string())?;
                backup::restore(&db,&document)?;
                Ok(document.keys.len())
            })();
            let _=slint::invoke_from_event_loop(move||{
                if let Some(ui)=weak.upgrade(){
                    ui.set_transfer_busy(false);
                    ui.set_restore_stage(0);
                    match result {
                        Ok(count)=>{
                            let refreshed=Projects::open_preview(&path).and_then(|db|{sync_list(&ui,&db)?;update_appearance(&ui,&db)});
                            let message=if refreshed.is_ok(){format!("Backup restored. {count} keys are protected on this device.")}else{"Backup restored. Reopen the app to refresh the workspace.".into()};
                            ui.set_backup_status(message.into());
                        }
                        Err(e)=>ui.set_backup_status(e.into()),
                    }
                }
            });
        });
    });
    let weak=ui.as_weak();
    ui.on_discard_backup(move||{
        if let Some(ui)=weak.upgrade(){
            selected.borrow_mut().take();
            ui.set_restore_stage(0);
            ui.set_backup_status("Restore cancelled. Nothing was changed.".into());
        }
    });
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args=env::args_os().collect::<Vec<_>>();
    if args.get(1).is_some_and(|arg| arg=="--transfer-fixture") {
        let action=args.get(2).and_then(|arg|arg.to_str()).ok_or("Choose a synthetic fixture action.")?;
        let path=PathBuf::from(args.get(3).ok_or("Choose a path for synthetic test data.")?);
        const FIXTURE_PASSWORD:&str="synthetic transfer passphrase";
        match action {
            "write-encrypted" => backup::write_file(&path,&backup::encode(&ntk_tester_core::transfer::Document::sample(),Some(FIXTURE_PASSWORD))?)?,
            "write-plain" => backup::write_file(&path,&backup::encode(&ntk_tester_core::transfer::Document::sample(),None)?)?,
            "verify" => {
                let got=backup::read_file(&path)?;
                let secret=if backup::is_plain(&got)? {None} else {Some(FIXTURE_PASSWORD)};
                let document=backup::decode(&got,secret)?;
                let expected=ntk_tester_core::transfer::Document::sample();
                let left=Zeroizing::new(serde_json::to_vec(&document)?);
                let right=Zeroizing::new(serde_json::to_vec(&expected)?);
                if left.as_slice()!=right.as_slice(){return Err("Cross-platform synthetic fixture did not match.".into());}
            }
            "verify-external" => {
                let given=backup::read_file(&path)?;
                let mode=backup::is_plain(&given)?;
                let pass=if mode {None} else {Some("Fixture only — ẹni ààbò 🚲")};
                let document=backup::decode(&given,pass)?;
                if document.keys.is_empty() || document.projects.is_empty() {return Err("The independent synthetic fixture lacked test records.".into());}
            }
            _ => return Err("Choose write-encrypted, write-plain, verify, or verify-external.".into()),
        }
        println!("Synthetic cross-platform backup fixture check passed.");
        return Ok(());
    }
    if env::args().any(|arg| arg == "--verify-rejected-key") {
        let check = providers::check(providers::Provider::Groq,"synthetic-native-qa-key-do-not-accept");
        if check.result != "Key rejected." || !check.models.is_empty() {
            return Err(format!("Expected a provider authentication rejection; got {}",check.result).into());
        }
        println!("Groq rejected the synthetic key; no generation was requested.");
        return Ok(());
    }
    let smoke = env::args().any(|arg| arg == "--verify-preview");
    let base = env::var_os("LOCALAPPDATA").or_else(|| env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".local").join("share")))
        .ok_or("No profile data directory is available")?;
    let folder = if smoke {
        env::temp_dir().join(format!(
            "ntk-native-ui-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos()
        ))
    } else {
        let exe = env::current_exe()?;
        let directory = exe.parent().ok_or("Cannot find the app directory")?;
        if directory.join("portable.flag").is_file() { directory.join("workspace") }
        else { base.join("NTK API Tester Native Preview") }
    };
    if smoke { fs::create_dir(&folder)?; } else { fs::create_dir_all(&folder)?; }
    let database = folder.join("ntk-native-preview.sqlite");
    let projects = Rc::new(Projects::open_preview(&database)?);
    let ui = TesterPreview::new()?;
    sync_list(&ui, &projects)?;
    update_appearance(&ui,&projects)?;
    setup_backup(&ui, database.clone(), projects.clone());
    let weak = ui.as_weak();
    let saved_projects = projects.clone();
    ui.on_save_project(move |name, description| {
        let Some(ui) = weak.upgrade() else { return; };
        match saved_projects.add(name.as_str(), description.as_str()) {
            Ok(_) => match sync_list(&ui, &saved_projects) {
                Ok(()) => ui.set_status("Project saved on this computer.".into()),
                Err(_) => ui.set_status("Saved. Reopen the preview to refresh the list.".into()),
            },
            Err(err) => ui.set_status(err.to_string().into()),
        }
    });
    let weak = ui.as_weak();
    let history_projects = projects.clone();
    ui.on_run_practice(move |scenario| {
        let Some(ui) = weak.upgrade() else { return; };
        let scenario = scenario.as_str();
        let text = match scenario {
            "Connection works" => "Connection works. In a live test, check Models for the provider’s listing.",
            "Key rejected" => "Key rejected. Check that the key is active and belongs to that provider.",
            "Too many requests" => "Too many requests. Wait for the provider’s limit to reset before retrying.",
            _ => "Choose a sample response.",
        };
        match history_projects.record_practice(scenario).and_then(|_| sync_list(&ui, &history_projects)) {
            Ok(()) => ui.set_result(SharedString::from(format!("Sample result: {text} No tokens used."))),
            Err(err) => ui.set_result(err.to_string().into()),
        }
    });
    let weak = ui.as_weak();
    let settings = projects.clone();
    ui.on_set_theme(move |enabled| {
        let Some(ui) = weak.upgrade() else { return; };
        if settings.set_appearance(enabled.as_str()).is_ok() { let _ = update_appearance(&ui,&settings); }
    });
    let weak = ui.as_weak();
    let key_store = projects.clone();
    ui.on_save_key(move |name,label,secret| {
        let Some(ui) = weak.upgrade() else { return; };
        if ui.get_busy() || ui.get_transfer_busy(){return;}
        let Some(provider) = providers::Provider::from_name(name.as_str()) else { return; };
        let saved = (|| -> Result<(),String> {
            let key = providers::review_key(secret.as_str()).map_err(str::to_owned)?;
            let protected = vault::protect(key.as_bytes()).map_err(str::to_owned)?;
            if let Err(error) = key_store.save_protected_key(provider.name(),label.as_str(),&protected) {
                let _ = vault::remove(&protected);
                return Err(error.to_string());
            }
            sync_list(&ui,&key_store).map_err(|e|e.to_string())
        })();
        ui.set_vault_status(match saved {
            Ok(()) => "Key saved in protected device storage. Use Check health & quota to retrieve available data.".into(),
            Err(err) => err.into(),
        });
    });
    let weak = ui.as_weak();
    let key_store = projects.clone();
    ui.on_remove_key(move |id| {
        let Some(ui) = weak.upgrade() else { return; };
        let result = (|| -> Result<(), String> {
            let (_, protected) = key_store.protected_key(id.into()).map_err(|e|e.to_string())?;
            vault::remove(&protected).map_err(str::to_owned)?;
            key_store.delete_key(id.into()).map_err(|e|e.to_string())?;
            sync_list(&ui,&key_store).map_err(|e|e.to_string())
        })();
        ui.set_vault_status(if result.is_ok() { "Key removed from this computer; the provider key was not revoked.".into() }
            else { result.unwrap_err().into() });
    });
    let cancel=std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let weak=ui.as_weak();let check_db=database.clone();let c=cancel.clone();
    ui.on_test_key(move|id|if let Some(ui)=weak.upgrade(){start_checks(&ui,check_db.clone(),vec![id.into()],c.clone())});
    let weak=ui.as_weak();let check_db=database.clone();let c=cancel.clone();let keys=projects.clone();
    ui.on_check_all(move||if let Some(ui)=weak.upgrade(){
        let ids=keys.vault_list().unwrap_or_default().into_iter().filter(|k|providers::Provider::from_name(&k.provider).is_some()).map(|k|k.id).collect();
        start_checks(&ui,check_db.clone(),ids,c.clone());
    });
    ui.on_cancel_checks(move||cancel.store(true,std::sync::atomic::Ordering::Relaxed));
    let provider_rows=["Groq","Google Gemini","OpenRouter","Airforce","Cohere","NaraRouter","SambaNova"].iter().filter_map(|name|providers::Provider::from_name(name))
        .map(|p|ProviderRow{name:p.name().into(),detail:p.capability().into()}).collect::<Vec<_>>();
    ui.set_provider_rows(ModelRc::new(VecModel::from(provider_rows)));
    let weak=ui.as_weak();
    ui.on_open_dashboard(move|name|{
        if let Some(p)=providers::Provider::from_name(name.as_str()){
            if webbrowser::open(p.dashboard()).is_err(){if let Some(ui)=weak.upgrade(){ui.set_live_result(format!("Open {} in your browser.",p.dashboard()).into());}}
        }
    });
    // Refresh countdown locally only while viewing quota pages; no network polling.
    let timer=slint::Timer::default();
    let weak=ui.as_weak();let keys=projects.clone();
    timer.start(slint::TimerMode::Repeated,std::time::Duration::from_secs(30),move||{
        if let Some(ui)=weak.upgrade(){if matches!(ui.get_page(),0|4|5) && !ui.get_busy(){let _=sync_quota(&ui,&keys);}}
    });
    if smoke {
        for section in 0..=9 {
            ui.set_page(section);
            assert_eq!(ui.get_page(),section);
        }
        ui.invoke_create_backup(true,false,"".into(),"".into());
        assert!(ui.get_backup_status().contains("Confirm"));
        ui.invoke_create_backup(false,false,"synthetic phrase for UI fixture".into(),"not the same fixture phrase".into());
        assert!(ui.get_backup_status().contains("matching"));
        ui.invoke_save_project("Native fixture".into(),"Offline UI sample".into());
        ui.invoke_run_practice("Connection works".into());
        ui.invoke_set_theme("dark".into());
        for provider in ["Groq","Google Gemini","OpenRouter","Airforce","Cohere","NaraRouter","SambaNova"] {
            ui.invoke_save_key(provider.into(),"Dummy key".into(),"dummy-fixture-only-not-valid".into());
        }
        assert_eq!(ui.get_projects().row_count(),1);
        assert_eq!(ui.get_keys().row_count(),7);
        assert_eq!(ui.get_history().row_count(),1);
        assert!(ui.get_dark());
        let reopened = Projects::open_preview(&database)?;
        assert_eq!(reopened.list()?[0].name,"Native fixture");
        assert!(reopened.dark_mode()?);
        let key_id=reopened.vault_list()?[0].id;
        let fixture=ntk_tester_core::quota::Snapshot{credential_id:key_id,time_unix_ms:quota::now()-1000,health:"Synthetic metadata accepted".into(),source:"Synthetic fixture".into(),note:"No network".into(),metrics:vec![ntk_tester_core::quota::Metric{label:"Daily requests".into(),scope:"Synthetic scope".into(),unit:"requests".into(),used:Some(50.0),limit:Some(50.0),remaining:Some(0.0),reset_unix_ms:Some(quota::now()+3600000)}]};
        reopened.record_quota(&fixture)?;
        let mut failed=fixture.clone();failed.time_unix_ms=quota::now();failed.health="Synthetic network failure".into();failed.metrics.clear();reopened.record_quota(&failed)?;
        sync_list(&ui,&reopened)?;
        assert_eq!(ui.get_quota_history().row_count(),2);
        assert!(ui.get_quota_rows().iter().any(|r|r.detail.contains("Last known (stale)")&&r.detail.contains("reported depleted")));
        assert!(ui.get_quota_summary().iter().any(|r|r.detail.contains("Synthetic network failure")));
        let portable=backup::snapshot(&reopened)?; assert_eq!(portable.quota_snapshots.len(),2);
        let bytes=backup::encode(&portable,Some("synthetic transfer passphrase"))?;
        assert_eq!(backup::decode(&bytes,Some("synthetic transfer passphrase"))?.quota_snapshots[0],fixture);
        for first in reopened.vault_list()? {
            assert!(providers::Provider::from_name(&first.provider).is_some());
            let (_, encrypted) = reopened.protected_key(first.id)?;
            assert_eq!(vault::unprotect(&encrypted)?.as_slice(),b"dummy-fixture-only-not-valid");
            ui.invoke_remove_key(i32::try_from(first.id)?);
        }
        assert!(reopened.vault_list()?.is_empty()); assert!(reopened.quota_history()?.is_empty());
        let mock=ntk_tester_core::transfer::Document::sample();
        assert!(backup::restore(&reopened,&mock).is_err(),"restore must not replace an existing workspace");
        let other=folder.join("restored");
        fs::create_dir(&other)?;
        let other_file=other.join("ntk-native-preview.sqlite");
        let restored=Projects::open_preview(&other_file)?;
        let encrypted=backup::encode(&mock,Some("synthetic transfer passphrase"))?;
        let first_copy=backup::decode(&encrypted,Some("synthetic transfer passphrase"))?;
        backup::restore(&restored,&first_copy)?;
        assert!(backup::restore(&restored,&first_copy).is_err(),"re-import must not overwrite");
        drop(restored);
        let restored=Projects::open_preview(&other_file)?;
        let roundtrip=backup::snapshot(&restored)?;
        assert_eq!(roundtrip.projects[0].id, 17);
        assert_eq!(roundtrip.history[0].time_unix_ms, 1735689643257);
        assert_eq!(roundtrip.models[0].name,"sample-model");
        assert_eq!(roundtrip.keys[0].project_id,Some(17));
        assert!(roundtrip.keys[0].secret==mock.keys[0].secret);
        let (_,sealed)=restored.protected_key(7)?;
        vault::remove(&sealed)?;
        restored.delete_key(7)?;
        assert!(backup::snapshot(&restored)?.history[0].credential_id.is_none());
        drop(restored);
        fs::remove_file(other_file)?;
        fs::remove_dir(other)?;
        println!("Verified encrypted cross-device backup, protected local restore, protected-existing-work guard, and persistence after reopen.");
        drop(reopened);
        drop(timer);
        drop(projects);
        drop(ui);
        fs::remove_file(database)?;
        fs::remove_dir(folder)?;
        println!("Verified native ten-section state, offline project/history/theme, seven protected dummy keys, actual quota snapshot persistence, unknown/stale/depleted states, encrypted backup and deletion.");
        return Ok(());
    }
    ui.run()?;
    Ok(())
}
