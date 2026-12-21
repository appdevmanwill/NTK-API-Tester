//! Local-only, cross-platform transfer format. Provider secrets never appear in errors.
use aes_gcm::{Aes256Gcm, KeyInit, Nonce, aead::{AeadInPlace}};
use ntk_tester_core::{Projects, transfer::{Document, Key}};
use std::{fs::{self, File, OpenOptions}, io::{Read, Write}, path::{Path, PathBuf}};
use zeroize::{Zeroize, Zeroizing};

const ENCRYPTED: &[u8; 8] = b"NTKAPIB1";
const PLAIN: &[u8; 8] = b"NTKAPIP1";
const LIMIT: usize = 8 * 1024 * 1024;
const BAD: &str = "The backup is invalid or uses an unsupported format. No data was changed.";

fn crypto(passphrase: &str, salt: &[u8]) -> Result<Aes256Gcm, &'static str> {
    if passphrase.chars().count() < 12 || passphrase.len() > 256 || passphrase.chars().any(char::is_control) {
        return Err("Use a backup passphrase with at least 12 characters, up to 256 UTF-8 bytes, and no control characters.");
    }
    let mut key = Zeroizing::new([0; 32]);
    ntk_backup_kdf::derive_key(passphrase.as_bytes(), salt, &mut *key);
    Aes256Gcm::new_from_slice(&*key).map_err(|_| "Could not prepare secure backup encryption.")
}
pub fn encode(document: &Document, password: Option<&str>) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    document.validate().map_err(|_| "This workspace contains values beyond the portable format's limits.")?;
    let mut payload = Zeroizing::new(serde_json::to_vec(document).map_err(|_| "Could not prepare the backup.")?);
    if payload.len() + 52 > LIMIT { return Err("This workspace exceeds the 8 MiB portable backup limit."); }
    let mut output = Zeroizing::new(Vec::new());
    if let Some(password) = password {
        let mut header = [0u8; 36];
        header[..8].copy_from_slice(ENCRYPTED);
        getrandom::fill(&mut header[8..]).map_err(|_| "Could not get secure randomness for the backup.")?;
        let cipher = crypto(password, &header[8..24])?;
        let tag = cipher.encrypt_in_place_detached(Nonce::from_slice(&header[24..36]), &header, &mut payload)
            .map_err(|_| "Could not encrypt the backup.")?;
        output.extend_from_slice(&header);
        output.extend_from_slice(&payload);
        output.extend_from_slice(&tag);
    } else {
        output.extend_from_slice(PLAIN);
        output.extend_from_slice(&payload);
    }
    Ok(output)
}
pub fn is_plain(bytes: &[u8]) -> Result<bool, &'static str> {
    if bytes.len() > LIMIT { return Err(BAD); }
    if bytes.starts_with(PLAIN) && bytes.len() > 8 { Ok(true) }
    else if bytes.starts_with(ENCRYPTED) && bytes.len() > 52 { Ok(false) }
    else { Err(BAD) }
}
pub fn decode(bytes: &[u8], password: Option<&str>) -> Result<Document, &'static str> {
    let document: Document = if is_plain(bytes)? {
        if password.is_some() { return Err(BAD); }
        serde_json::from_slice(&bytes[8..]).map_err(|_| BAD)?
    } else {
        let password = password.ok_or("Enter the passphrase used to create this backup.")?;
        let header = &bytes[..36];
        let tag_start = bytes.len() - 16;
        let mut payload = Zeroizing::new(bytes[36..tag_start].to_vec());
        crypto(password, &header[8..24])?.decrypt_in_place_detached(Nonce::from_slice(&header[24..36]), header, &mut payload,
            aes_gcm::Tag::from_slice(&bytes[tag_start..])).map_err(|_| "The passphrase is wrong, or the backup is damaged. No data was changed.")?;
        serde_json::from_slice(&payload).map_err(|_| BAD)?
    };
    document.validate().map_err(|_| BAD)?;
    Ok(document)
}
pub fn snapshot(projects: &Projects) -> Result<Document, String> {
    let (mut document, sealed) = projects.export_transfer().map_err(|e| e.to_string())?;
    for row in sealed {
        let secret = super::vault::unprotect(&row.sealed).map_err(|_| "A saved key could not be unlocked. No backup was written.")?;
        let secret = std::str::from_utf8(&secret).map_err(|_| "A saved key could not be read. No backup was written.")?;
        document.keys.push(Key { id:row.id, label:row.label, provider:row.provider, project_id:row.project_id, secret:secret.into() });
    }
    Ok(document)
}
pub fn restore(projects: &Projects, document: &Document) -> Result<(), String> {
    document.validate().map_err(|_| BAD)?;
    if !projects.transfer_empty().map_err(|e| e.to_string())? { return Err("Restore requires an empty workspace. Your existing work was not changed.".into()); }
    let mut prepared = Vec::new();
    let operation = (|| {
        for key in &document.keys {
            prepared.push(super::vault::protect(key.secret.as_bytes()).map_err(str::to_owned)?);
        }
        let sealed: Vec<_> = prepared.iter().map(|blob| blob.as_slice()).collect();
        projects.restore_transfer(document, &sealed).map_err(|e| e.to_string())
    })();
    if let Err(reason) = operation {
        let mut cleanup_failed = false;
        for blob in &mut prepared {
            if super::vault::remove(blob).is_err() { cleanup_failed = true; }
            blob.zeroize();
        }
        if cleanup_failed { return Err("Restore did not change the workspace, but device credential cleanup could not finish.".into()); }
        return Err(reason);
    }
    Ok(())
}
pub fn read_file(path: &Path) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    if !fs::metadata(path).map(|m| m.is_file() && m.len() <= LIMIT as u64).unwrap_or(false) { return Err(BAD); }
    let mut bytes = Zeroizing::new(Vec::new());
    let file = File::open(path).map_err(|_| "Could not open the selected backup file.")?;
    if !file.metadata().map(|m| m.is_file()).unwrap_or(false) { return Err(BAD); }
    file.take((LIMIT + 1) as u64).read_to_end(&mut bytes).map_err(|_| "Could not read the selected backup file.")?;
    is_plain(&bytes)?;
    Ok(bytes)
}
pub fn write_file(path: &Path, bytes: &[u8]) -> Result<(), &'static str> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)] {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists {
        "A file already exists at that location. Choose a new filename."
    } else { "Could not create the backup in that folder." })?;
    if file.write_all(bytes).and_then(|()| file.sync_all()).is_err() {
        drop(file);
        let deleted = fs::remove_file(path).is_ok();
        return Err(if deleted { "Could not finish writing the backup." } else { "Writing failed. Delete the incomplete backup from the selected folder." });
    }
    Ok(())
}
#[cfg(windows)]
pub fn choose_file(save: bool) -> Result<Option<PathBuf>, &'static str> {
    let dialog = rfd::FileDialog::new().add_filter("NTK API Tester backup", &["ntkbackup"]);
    let path = if save { dialog.set_title("Save a local backup").set_file_name("NTK-API-Tester.ntkbackup").save_file() }
        else { dialog.set_title("Open a local backup").pick_file() };
    Ok(path)
}
#[cfg(target_os = "linux")]
pub fn choose_file(save: bool) -> Result<Option<PathBuf>, &'static str> {
    use std::os::unix::ffi::OsStringExt;
    let mut command = std::process::Command::new("/usr/bin/zenity");
    command.args(["--file-selection", "--file-filter=NTK API Tester backup | *.ntkbackup"]);
    if save { command.args(["--save", "--title=Save a local backup", "--filename=NTK-API-Tester.ntkbackup"]); }
    else { command.arg("--title=Open a local backup"); }
    let mut result = command.output().map_err(|_| "The local file chooser is unavailable. Install the zenity package.")?;
    if result.status.code() == Some(1) { return Ok(None); }
    if !result.status.success() || !result.stdout.ends_with(b"\n") { return Err("Could not open the local file chooser."); }
    result.stdout.pop();
    if result.stdout.is_empty() { return Ok(None); }
    Ok(Some(PathBuf::from(std::ffi::OsString::from_vec(result.stdout))))
}
#[cfg(not(any(windows, target_os = "linux")))]
pub fn choose_file(_: bool) -> Result<Option<PathBuf>, &'static str> { Err("Local file selection is not supported on this platform.") }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn portable_format_and_fail_closed() {
        let d = Document::sample();
        let encrypted = encode(&d, Some("synthetic transfer passphrase")).unwrap();
        assert!(encrypted.starts_with(ENCRYPTED));
        assert!(!encrypted.windows(20).any(|w| w == &b"synthetic-dummy-only"[..]));
        assert!(decode(&encrypted, Some("synthetic incorrect passphrase")).is_err());
        let mut damaged = encrypted.to_vec();
        damaged[34] ^= 2;
        assert!(decode(&damaged, Some("synthetic transfer passphrase")).is_err());
        let good = decode(&encrypted, Some("synthetic transfer passphrase")).unwrap();
        assert!(good.keys[0].secret == d.keys[0].secret);
        assert!(good.history[0].time_unix_ms == d.history[0].time_unix_ms);
        assert!(good.models[0].name == d.models[0].name);
        assert!(good.keys[0].project_id == d.keys[0].project_id);
        let plain = encode(&d, None).unwrap();
        assert!(plain.starts_with(PLAIN));
        assert!(decode(&plain, Some("synthetic transfer passphrase")).is_err());
        assert!(decode(&plain, None).unwrap().keys[0].secret == d.keys[0].secret);
        assert!(encode(&d, Some("short")).is_err());
    }
}
