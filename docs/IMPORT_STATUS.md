> **Superseded on 2026-12-22.** The owner chose `server/` as the main application, so the V14 import is no longer planned. Kept for history.

# Import status and release gate

This branch is a **staging branch**, not a deployable app. It inherits the V15
foundation and contains local usage telemetry, but the complete V14 application
has **not** been pushed here. The `Integrated application checks` workflow
fails intentionally until the source import is complete.

## Import the reviewed archive (Windows PowerShell)

1. Download the latest source-only V14/V15 integration archive from the
   ChatGPT conversation, and extract it into a temporary directory.
2. Clone this repository and check out `feat/import-v14-v15-app`.
3. Inspect `AGENTS.md`, `CLAUDE.md`, `package.json` and the current tree.
4. Copy **only** reviewed text source and config from the extracted archive.
   Preserve the branch's `.github/workflows`, `src/*.mjs` foundation modules,
   and `tests/v15-usage-meter.test.js` unless deliberately reconciling them.
   Never import `data/`, model weights, SQLite databases, secrets, credentials,
   runtime DLLs, evidence screenshots, or generated output.
5. Check `git status --short` and `git diff --check`; scan staged files for
   credentials. Verify that no ignored binary is staged.
6. Run `npm ci --ignore-scripts --no-audit --no-fund` and `npm test` on
   Node 22. Fix all test failures before pushing.
7. Commit and push to the staging branch, review the CI results, and keep
   PR #2 in draft until the complete application passes.

Do not overwrite the foundation modules with similarly named V14 files
without comparing semantics. In particular, V14 billing uses USD micro-units;
V15 prototype finance modules may use generic minor units. **Do not combine
these without an explicit conversion and tests.**

## Production safety gates

- The existing billing implementation is synthetic, not proof of settled funds.
- Usage telemetry is not a quota ledger or a provider billing record.
- Cloud AI spend and production billing remain disabled.
- A successful local test run is not equivalent to a passing GitHub CI run.
- Do not merge to `main` or deploy until all integration, security and
  operational checks pass.
