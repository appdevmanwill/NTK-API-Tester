NTK API Tester — Windows portable

Extract the whole ZIP to a writable folder, then double-click NTK API Tester.exe.
Keep portable.flag beside it. The app keeps projects and settings in workspace/
beside the executable. The installer edition keeps them in the Windows profile.

API keys are protected for the Windows user who saved them. Copying workspace/
can move projects and settings, but it does not unlock those keys on another
Windows account or computer. The app never asks for a sign-in. Sync is separate.

Supported live checks in this build: Groq, Google Gemini, OpenRouter, Airforce, Cohere, NaraRouter, and SambaNova.
These are read-only connection checks. They do not generate model responses.

0.3+: Health and Usage show read-only checks and provider-reported observations. Unknown values are not zero. Use version 0.3+ to restore backups containing quota observations.
