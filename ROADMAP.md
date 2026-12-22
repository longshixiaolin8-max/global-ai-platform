# Roadmap

1. **Meaning-based search**: add optional local embeddings next to keyword search. Target: the paraphrased set in `test/fixtures/knowledge/cases.json`.
2. **PDF text extraction**, in the browser or a sandboxed process.
3. **Long-term memory**: facts the user approves, visible and editable.
4. **Password change**, then email verification and reset (needs a mail service).
5. **Model comparison**: a larger, independent task set feeding `src/eval-gated-router.mjs`.
6. **Payments**: signed webhook in test mode → `Ledger.credit/clawback`. Needs owner approval.
7. **First paid provider**: verified price table → `Ledger.reserve`. Needs owner approval and a spending limit.
