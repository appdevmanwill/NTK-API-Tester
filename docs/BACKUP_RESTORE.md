# Backup and restore

1. Stop the app with Ctrl+C and close other NTK instances.
2. Privately copy the **entire packages/server/data/** folder, including ntk-api-tester.db, .encryption-key and any SQLite -wal/-shm files still present. Do not publish or upload this backup with review source.
3. To restore, stop the destination app, preserve its current data folder privately, then restore the complete matching folder at packages/server/data/.
4. Start the app and inspect saved keys/history. Do not mix a database with a different master key.

The FINAL ZIP intentionally has no personal runtime data. For a move to another computer, use the source ZIP and a separately protected private backup. Never put both database and master key in a public archive.

An older root-level data/ folder, if present, is a separate legacy store; it was preserved and not merged. Back it up separately if needed. Normal launch methods use the accepted V16 packages/server/data store. Deleting a key in the app does not revoke it at the provider. Account revocation remains owner-managed.
