//! Linux desktop credentials use the installed Secret Service keyring.
use std::{fs, io::Write, process::{Command, Stdio}};
use zeroize::Zeroizing;

const SERVICE_ERROR: &str = "Linux keyring unavailable or locked. Unlock the desktop keyring and check that libsecret-tools is installed.";
const PREFIX: &str = "ntk-secret-service-v1:";
const APP: &str = "com.ntk.apitester";

fn valid_id(value: &str) -> bool {
    value.len() == 36 && value.bytes().enumerate().all(|(i, b)| {
        if [8,13,18,23].contains(&i) { b == b'-' }
        else { b.is_ascii_hexdigit() }
    })
}

fn id_from_record(record: &[u8]) -> Result<&str, &'static str> {
    std::str::from_utf8(record).ok().and_then(|s|s.strip_prefix(PREFIX))
        .filter(|id|valid_id(id)).ok_or("This key was not saved by the Linux desktop keyring.")
}

fn secret_tool(operation: &str, id: &str, secret: Option<&[u8]>) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    let mut cmd = Command::new("/usr/bin/timeout");
    cmd.args(["--kill-after=1s", "10s", "/usr/bin/secret-tool", operation]);
    if operation == "store" { cmd.arg("--label=NTK API Tester credential"); }
    cmd.args(["application", APP, "credential-id", id])
        .stderr(Stdio::null())
        .stdout(if operation == "lookup" { Stdio::piped() } else { Stdio::null() })
        .stdin(if secret.is_some() { Stdio::piped() } else { Stdio::null() });
    let mut child = cmd.spawn().map_err(|_| SERVICE_ERROR)?;
    if let Some(secret) = secret {
        let wrote = child.stdin.take().is_some_and(|mut io| io.write_all(secret).is_ok());
        if !wrote {
            let _ = child.kill();
            let _ = child.wait();
            return Err(SERVICE_ERROR);
        }
    }
    let output = child.wait_with_output().map_err(|_| SERVICE_ERROR)?;
    let mut bytes = Zeroizing::new(output.stdout);
    if !output.status.success() { return Err(SERVICE_ERROR); }
    if operation == "lookup" {
        if bytes.last() == Some(&b'\n') { bytes.pop(); }
        if bytes.is_empty() || bytes.len() > 500 || !bytes.iter().all(|b|b.is_ascii_graphic()) {
            return Err("The saved key could not be read from the Linux keyring.");
        }
    }
    Ok(bytes)
}

pub fn protect(plain: &[u8]) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    let value = fs::read_to_string("/proc/sys/kernel/random/uuid").map_err(|_| SERVICE_ERROR)?;
    let id = value.trim();
    if !valid_id(id) { return Err(SERVICE_ERROR); }
    secret_tool("store", id, Some(plain))?;
    Ok(Zeroizing::new(format!("{PREFIX}{id}").into_bytes()))
}

pub fn unprotect(record: &[u8]) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    secret_tool("lookup", id_from_record(record)?, None)
}

pub fn remove(record: &[u8]) -> Result<(), &'static str> {
    secret_tool("clear", id_from_record(record)?, None).map(|_|())
}

#[test]
fn validates_only_scoped_references() {
    assert!(id_from_record(b"ntk-secret-service-v1:00000000-0000-4000-8000-000000000001").is_ok());
    assert!(id_from_record(b"--flag").is_err());
    assert!(id_from_record(b"ntk-secret-service-v1:../not-a-uuid").is_err());
}
