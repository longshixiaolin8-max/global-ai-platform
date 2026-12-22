# Roadmap

1. **Report quality**: measure with a larger local model and more languages; rewrite left-out sentences once.
2. **Meaning-based search**: add optional local embeddings next to keyword search. Target: the paraphrased set in `test/fixtures/knowledge/cases.json`.
3. **Word files and OCR** for scanned PDFs, which also covers PDFs without letter information.
4. **Long-term memory**: facts the user approves, visible and editable.
5. **Password change**, then email verification and reset (needs a mail service).
6. **More interface languages**, reviewed by native speakers.
7. **Model comparison**: a larger, independent task set feeding `src/eval-gated-router.mjs`.
8. **Payments**: signed webhook in test mode → `Ledger.credit/clawback`. Needs owner approval.
9. **First paid provider**: verified price table → `Ledger.reserve`. Needs owner approval and a spending limit.
