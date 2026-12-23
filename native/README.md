# Build NTK API Tester yourself

This directory contains the standalone Windows, Linux and Android apps. The browser demo and any separately managed private deployment are not prerequisites. Sample checks and the workspace work offline. Live, user-initiated read-only checks support seven provider types: Groq, Google Gemini, OpenRouter, Airforce, Cohere, NaraRouter and SambaNova. Airforce model discovery can return a public catalog and does not by itself prove key validity; OpenRouter checks key authentication, not generation access. No credentials are bundled. Not all of the older web app's provider or quota features are in the native release.

## Windows x64

The approved Windows v0.4.2 portable release adds a split key monitor, percentage gauges, reset countdowns, help and offline guidance. This source includes the exact reviewed desktop changes. Linux, Android and Windows Setup downloads remain at v0.3.0; build and test those platforms independently before updating. The Cargo package version remains 0.4.0 internally; the reviewed UI and release tag identify the 0.4.2 revision.

Install stable Rust, the Microsoft C++ Build Tools and Windows SDK for the MSVC target, or use the GNU/LLVM build script with the dependencies and tool locations it documents. From the repository root:

    cargo test --locked --manifest-path native/core/Cargo.toml
    cargo build --locked --release --manifest-path native/desktop/Cargo.toml

Run the executable from native/desktop/target/release (unless you configured a different Cargo target directory). To make an installer and portable ZIP, install NSIS and run native/packaging/windows/package.ps1 with the executable, a fresh OutputDirectory, and MakeNsis path. Portable storage requires a writable extracted folder and portable.flag beside the executable.

## Linux x86-64

The downloadable builds target Ubuntu 26.04 with a desktop session, Zenity for file selection, and an unlocked Secret Service keyring. Run native/packaging/linux/package.sh with an output directory and your built executable. See native/packaging/linux/README.txt and the packaging script for OS dependencies. Building for an older distro requires rebuilding against that distro and checking its dependencies; the provided binary is not universal.

## Android

Use the Gradle and SDK versions in native/android. Build your own debug APK for local development, or create and safeguard your own release signing key. You cannot update the public signed APK with an APK signed with a different certificate. See native/android/README.md for the exact commands.

## Backup & Restore

Choose encrypted or unencrypted. For encrypted backups, keep your passphrase separately. There is no password-recovery service. Anyone who obtains an unencrypted file can read and use the keys inside it, even if you made the file offline. Move the file yourself, restore into a new workspace, and verify the projects, keys and history before removing the original. The app neither uploads your backup file nor restores it automatically. Avoid shared or synced folders for unencrypted files. Restored keys are protected by the receiving device. This is transfer, not synchronization.

For the health/usage dashboard, scope, reset behavior and each provider's limitations, see [the monitoring guide](docs/USAGE-MONITOR.md). For downloads, exact checksums, tested platforms, and known limitations, see the native release on GitHub.