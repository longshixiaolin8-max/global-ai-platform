# Changelog

## 0.16.0-alpha — 2026-12-22
- Added a runnable local AI chat app in `server/`.
- Added a durable, atomic quota and prepaid ledger.
- Fixed the failing usage meter test: it expected the original event to vanish after a conflicting replay was rejected. The meter was correct.
- Ignored `data/`, so SQLite `-wal` and `-shm` files cannot be committed.
