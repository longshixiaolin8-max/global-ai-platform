# Roadmap

Between the steps: improvement rounds as described in `.claude/skills/improve-app/SKILL.md`. Next: what makes $10 worth paying, because plain chat is free elsewhere. Exact totals over tables without a local model are done (0.74). Answers from the web with sources are done (0.75). A client for the Messages API of Claude is done (0.76). So is the real price for an answer that the customer stops (0.77). The automatic choice of a skill by a cheap cloud model is done (0.78). So are "Ask me first" and the name of a skill (0.79). Suggestions for the memory work for customers who switch them on (0.80). Long chats cost less through the provider's cache (0.81). Files are found by meaning without a local model (0.82). Each runs at the customer's real cost and only with credit. The plan can be changed while a subscription runs (0.83, switched on after a test with Stripe). Pictures are made from a description (0.84, switched on once a service is chosen). Next: search by meaning in reports without a local model.

1. **Stripe test mode**: run a payment, a refund, a cancellation and a change of the plan end to end. Free, but needs the owner's Stripe account.
2. **Email verification and password reset by email** (needs a mail service). Do this before a public free trial, or one person can use up the trials. A recovery code already works without one.
3. **First cloud model**: measure the candidates in `docs/MODEL_SELECTION.md`. Costs money, so it needs the owner's approval and a limit.
4. **More interface languages**, reviewed by native speakers.
5. **Public launch**: hosting, HTTPS, terms, privacy, refunds, tax and an independent security review. Needs owner approval. The technical steps are in `docs/PUBLISHING.md`.
