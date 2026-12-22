# Changelog

## 0.19.0-alpha — 2026-12-22
- Added PDF files. Answers and reports cite the page.
- Wrapped lines, columns, simple tables, headings and right-to-left lines are put back in reading order.
- Scanned, locked and damaged PDFs are refused with the reason, and pages that could not be read are counted.
- `npm install` is now needed for PDF support.

## 0.18.0-alpha — 2026-12-22
- Added reports from your files, with a source for every sentence and a list of the sentences that could not be confirmed.
- Added a Japanese interface. English stays the default for other browsers.
- File search now also handles Korean and Thai, and text that mixes scripts.
- Right-to-left text is displayed in the right direction.
- Databases from 0.16 and 0.17 upgrade automatically.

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
