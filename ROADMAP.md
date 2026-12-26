# Roadmap

Between the steps: improvement rounds as described in `.claude/skills/improve-app/SKILL.md`. Next: calculations in reports; sums, dates and days of the week in ordinary questions worked out by the program (8 of Qwen's 13 mistakes on hard questions were of this kind); whether an answer with reasoning switched on is worth the wait for hard questions, such as checking code.

1. **Stripe test mode**: run a payment, a refund and a cancellation end to end. Free, but needs the owner's Stripe account.
2. **Email verification and password reset by email** (needs a mail service). A recovery code already works without one.
3. **First cloud model**: measure the candidates in `docs/MODEL_SELECTION.md`. Costs money, so it needs the owner's approval and a limit.
4. **More interface languages**, reviewed by native speakers.
5. **Public launch**: hosting, HTTPS, terms, privacy, refunds, tax and an independent security review. Needs owner approval. The technical steps are in `docs/PUBLISHING.md`.
