# Roadmap

1. **Import V14** (blocked: owner must provide the archive), then reconcile duplicate modules.
2. **Knowledge search**: upload text files, SQLite full-text search, answers that cite their source passage. No new cost.
3. **Quality evaluation**: a fixed task set run against each local model, feeding `src/eval-gated-router.mjs` with measured results.
4. **Account safety**: account deletion, password change, email verification.
5. **Payments**: signed webhook in test mode → `Ledger.credit/clawback`. Needs owner approval.
6. **First paid provider**: verified price table → `Ledger.reserve`. Needs owner approval and a spending limit.
