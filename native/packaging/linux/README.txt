NTK API Tester | Native Linux preview
For x86-64 desktop Linux. Check the release notes for the verified Ubuntu version.
Portable: extract the archive into a writable folder, then open NTK API Tester.
The marker portable.flag keeps projects and history in a workspace folder
beside the executable. Do not extract over an unrelated installation.
Installable: open the .deb in a package installer or install it with apt.
An installed copy stores projects and history in your local data folder.
Both builds need the Linux desktop libraries, a compatible GNU libc version, libsecret-tools, and Zenity for file selection. Older distributions were not verified.
For saved keys, both builds require an unlocked Secret Service desktop keyring
such as GNOME Keyring. Actual keys are not stored in the portable workspace
and do not move with it. The app does not fall back to plaintext for everyday key storage.
No account sign-in. Read-only connection checks need Internet. Practice does not.
Supported live checks: Groq, Google Gemini, OpenRouter, Airforce, Cohere, NaraRouter and SambaNova. Airforce catalog is not proof of key authentication; OpenRouter checks key metadata only.
No cloud sync, Firebase, web demo, or paid generation requests. Workspace backup and restore work with a file you control. Choose password-encrypted export for regular use; an unencrypted backup is openly readable and may contain API keys. Store it only in a trusted location. Never share backup files or passwords.
Built with Slint: https://slint.dev/


0.3+: Usage shows provider-reported observations, not inferred zeros or external request history. Restore quota backups into 0.3+; older versions may not preserve the new observations.
