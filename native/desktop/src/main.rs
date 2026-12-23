use std::{cell::RefCell, env, fs, path::PathBuf, rc::Rc};
use zeroize::Zeroizing;
use ntk_tester_core::Projects;
use slint::{Model, ModelRc, SharedString, VecModel};
mod providers;
mod vault;
mod backup;

slint::slint! {
    export { TesterPreview, KeyRow } from "src/workspace.slint";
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
    Ok(())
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
        if ui.get_transfer_busy() {return;}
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
            Ok(()) => "Key saved in protected device storage. Use Check connection to test it.".into(),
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
    let weak = ui.as_weak();
    let check_db = database.clone();
    ui.on_test_key(move |id| {
        let Some(ui) = weak.upgrade() else { return; };
        if ui.get_busy() { return; }
        let Ok((name,sealed)) = projects.protected_key(id.into()) else { ui.set_live_result("Saved key not found.".into()); return; };
        let Some(provider) = providers::Provider::from_name(&name) else { return; };
        let Ok(key) = vault::unprotect(&sealed) else { ui.set_live_result("Could not unlock the key. Check your device credential storage.".into()); return; };
        if std::str::from_utf8(&key).is_err() { ui.set_live_result("Stored key is invalid.".into()); return; }
        ui.set_busy(true);
        ui.set_models(ModelRc::new(VecModel::<SharedString>::default()));
        let weak = weak.clone();
        let database = check_db.clone();
        std::thread::spawn(move || {
            let result = providers::check(provider,std::str::from_utf8(&key).expect("key was validated"));
            drop(key);
            let _ = slint::invoke_from_event_loop(move || {
                let Some(ui) = weak.upgrade() else { return; };
                let persisted = Projects::open_preview(&database).and_then(|store| {
                    store.record_key_connection(id.into(),provider.name(),result.result,&result.models)?;
                    sync_list(&ui,&store)
                }).is_ok();
                ui.set_live_result(SharedString::from(format!("{}{}",result.result,if persisted { "" } else { " History could not be saved." })));

                ui.set_busy(false);
            });
        });
    });
    if smoke {
        for section in 0..=8 {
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
        for first in reopened.vault_list()? {
            assert!(providers::Provider::from_name(&first.provider).is_some());
            let (_, encrypted) = reopened.protected_key(first.id)?;
            assert_eq!(vault::unprotect(&encrypted)?.as_slice(),b"dummy-fixture-only-not-valid");
            ui.invoke_remove_key(i32::try_from(first.id)?);
        }
        assert!(reopened.vault_list()?.is_empty());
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
        drop(ui);
        fs::remove_file(database)?;
        fs::remove_dir(folder)?;
        println!("Verified native nine-section state, offline project/history/theme, and protected dummy key save/remove.");
        return Ok(());
    }
    ui.run()?;
    Ok(())
}
