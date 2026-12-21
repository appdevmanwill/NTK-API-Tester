// Keep the expensive, standard PBKDF2 path optimized even in preview desktop builds.
#[inline(never)]
pub fn derive_key(password: &[u8], salt: &[u8], key: &mut [u8; 32]) {
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(password, salt, 600_000, key);
}