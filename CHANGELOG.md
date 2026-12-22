# Changelog

## 0.17.0-alpha — 2026-12-22
- Added file search: answers can use your text files and link to the passages they were given.
- Added account deletion. Export now includes files.
- `server/` is now the main application. The CI job that waited for the V14 import now tests and starts the real app.
- Fixed Stop sometimes leaving the model running and losing the partial answer.
- Databases from 0.16 upgrade automatically.

## 0.16.0-alpha — 2026-12-22
- Added a runnable local AI chat app in `server/`.
- Added a durable, atomic quota and prepaid ledger.
- Fixed the failing usage meter test: it expected the original event to vanish after a conflicting replay was rejected. The meter was correct.
- Ignored `data/`, so SQLite `-wal` and `-shm` files cannot be committed.
