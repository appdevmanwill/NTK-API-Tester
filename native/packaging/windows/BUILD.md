# Windows standalone app

The public native app builds from this directory without the website, Firebase, Node, or a provider account. An internet connection is needed to obtain Rust dependencies on the first build, and later only when you request a live provider check.

In an x64 Developer PowerShell with stable Rust and Visual Studio Build Tools installed, build with:

```powershell
cargo build --locked --release --manifest-path native/desktop/Cargo.toml
cargo test --locked --manifest-path native/core/Cargo.toml
```

The application is `native/desktop/target/release/ntk-api-tester-desktop-preview.exe`. Run it directly, or call `native/packaging/windows/package.ps1` with the compiled executable, an empty output directory, and the path to `makensis.exe` from NSIS. For the separate GNU/LLVM build used on Elite, `native/build-windows-preview.ps1` documents the required local Rust and llvm-mingw tool locations.

For portable use, extract the entire ZIP to a writable folder and retain `portable.flag`. The installed edition stores workspace data in the Windows user profile. Neither stores plain API keys in its workspace database. Export via Settings → Backup & Restore rather than copying the SQLite database between devices. Backup files are private, even when encrypted. Use a strong backup passphrase or deliberately confirm an unencrypted export; unencrypted files expose their keys to anyone who can read them. Restore to an empty workspace to protect existing work.

Use `--verify-preview` for a disposable offline smoke test. The `--transfer-fixture` options are for synthetic interoperability QA only; do not supply actual credentials or personal backups.
