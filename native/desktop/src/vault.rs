//! Platform-native credential protection.
use zeroize::Zeroizing;
#[cfg(windows)]
fn transform(input: &[u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    use std::{ptr::{null, null_mut}, slice};
    use zeroize::Zeroize;
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };
    let mut buf = Zeroizing::new(input.to_vec());
    let source = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(buf.len()).map_err(|_| "Credential too large.")?,
        pbData: buf.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
    let success = unsafe {
        if encrypt { CryptProtectData(&source, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) }
        else { CryptUnprotectData(&source, null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) }
    };
    if success == 0 || out.pbData.is_null() { return Err("Windows could not open or protect this key for your account."); }
    let value = unsafe {
        let bytes = slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let value = Zeroizing::new(bytes.to_vec());
        bytes.zeroize();
        LocalFree(out.pbData.cast());
        value
    };
    Ok(value)
}
#[cfg(not(any(windows, target_os = "linux")))]
fn transform(_: &[u8], _: bool) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    Err("Secure credential storage is not supported on this platform.")
}
#[cfg(not(target_os = "linux"))]
pub fn protect(plain: &[u8]) -> Result<Zeroizing<Vec<u8>>, &'static str> { transform(plain,true) }
#[cfg(not(target_os = "linux"))]
pub fn unprotect(data: &[u8]) -> Result<Zeroizing<Vec<u8>>, &'static str> { transform(data,false) }

#[cfg(all(test,windows))]
mod tests {
    #[test]
    fn windows_protection_round_trip() {
        let input = b"test-only-native-fixture";
        let protected = super::protect(input).unwrap();
        assert!(!protected.windows(input.len()).any(|window| window == input));
        assert_eq!(super::unprotect(&protected).unwrap().as_slice(), input);
        assert!(super::unprotect(b"dummy not ciphertext").is_err());
    }
}

#[cfg(target_os = "linux")]
#[path = "linux_vault.rs"]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::{protect, remove, unprotect};
#[cfg(not(target_os = "linux"))]
pub fn remove(_: &[u8]) -> Result<(), &'static str> { Ok(()) }