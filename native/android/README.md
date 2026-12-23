# NTK API Tester — Android 0.3.0

This is a native Kotlin and Jetpack Compose app, not a browser wrapper. It opens without sign-in and uses local SQLite for projects, history, and model metadata, with Android Keystore protecting saved key values.

## Build
Use Android 8 or newer on the device. Install JDK 17 or 21, Gradle 9.1.0, Android SDK 36.1, and Build Tools 36.1.0. Set ANDROID_HOME to your SDK directory. From here run:

- gradle :app:assembleRelease — unsigned release APK under app/build/outputs/apk/release
- gradle :app:assembleDebug :app:assembleDebugAndroidTest — internal fixture APKs, not for public distribution

For your own distribution, use your own properly backed-up signing key. Align and sign the release APK with Android Build Tools and verify it with apksigner verify. An APK you sign yourself will not install as an update to the official distribution. No release-signing materials are part of the source.

## Current Android scope
- Connect to Groq, Google Gemini, OpenRouter, Airforce, Cohere, NaraRouter, or SambaNova for read-only connection checks; no paid generation or silent fallback.
- No-key demo, projects, key organization, local check history, and Light, Dark and System appearance.
- Compare shows actual observed saved-key health, quotas and remaining allowances, never synthetic latency. Usage is a timestamped local snapshot, not a provider event log. OpenRouter reports documented key spend, budgets, and applicable free-model allowance; Groq and SambaNova report documented rate-limit headers only when present. Airforce and NaraRouter use the documented free balance read if accepted and parseable. Gemini and Cohere provide dashboard links for project/trial usage. Unknown metrics remain unavailable, stale observations are marked, and shared quotas are not summed. No paid generation occurs. No Firebase sync or cloud vault. Airforce catalog success does not prove key validity; OpenRouter checks key authentication without checking models. Model-list checks do not prove generation access and return bounded results.
- Automatic Android cloud backup and device transfer are disabled. To move your projects, keys, history, and theme, open Settings → Backup and restore and choose an explicit local backup. Encrypted is the default. An unencrypted backup exposes the actual API keys in the file: never share it. Restore needs an empty workspace and never overwrites existing data. No background sync or remote file provider is used. Usage snapshots are included in encrypted backups via the optional quotaSnapshots field. Restore these on v0.3.0 or newer; older versions may ignore the extension. The most recent 10,000 snapshots are retained; per-key history displays 200. Do not uninstall an app containing important keys without a verified backup. Never use a debug APK as a replacement for a production-signed installation.

Android instrumentation is in app/src/androidTest and uses dummy data, not live credentials. It checks project reopening, encrypted local storage, and history/model persistence. verify-preview.ps1 drives an isolated emulator.




