# Roadmap

Between the steps: improvement rounds as described in `.claude/skills/improve-app/SKILL.md`. Next: reports with a cloud model for paying customers; the texts of the app when it is offered on the internet ("this computer"); calculations in reports; days between dates that stand in files, not in the question; a note below an answer with a wrong weekday; a check that an answer to a hard question was not cut off.

1. **Stripe test mode**: run a payment, a refund and a cancellation end to end. Free, but needs the owner's Stripe account.
2. **Email verification and password reset by email** (needs a mail service). A recovery code already works without one.
3. **First cloud model**: measure the candidates in `docs/MODEL_SELECTION.md`. Costs money, so it needs the owner's approval and a limit.
4. **More interface languages**, reviewed by native speakers.
5. **Public launch**: hosting, HTTPS, terms, privacy, refunds, tax and an independent security review. Needs owner approval. The technical steps are in `docs/PUBLISHING.md`.
