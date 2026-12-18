# Global AI Platform V15 — zero-upfront, loss-limited architecture

Status: foundation proposal; **not** a claim that V14 is integrated or production ready.

## Economic constraints
- No paid infrastructure, model API, domain, or subscription may be activated before verified prepaid funds and explicit operator approval.
- "Zero risk" is impossible: refunds, disputes, fraud, taxes, outages, provider policy changes, and time costs remain.
- No free trial may call billable external inference. Default to local inference or explicitly zero-cost providers.
- Prefer usage-based prepaid credits; do not promise unlimited AI.
- Recognize revenue net of payment fees, taxes, refund reserves, and infrastructure/inference costs.
- Deny requests on exhausted credits, uncertain provider prices, missing metering, or unavailable billing.
- Never trust a client-supplied balance, cost, role, tenant ID, or payment status.

## V14 import gate
1. Import audited V14 source from an intact archive into a feature branch, preserving provenance and licenses.
2. Exclude model weights, secrets, databases, caches, node_modules, and generated assets from Git.
3. Run existing tests; capture baseline before changing functionality.
4. Audit auth, cross-tenant isolation, SSRF, command execution, prompt injection, data retention, and license obligations.
5. Integrate admission control with **server-side** atomic credit reservation and reconciliation.
6. Ship behind feature flags; production billing and paid providers remain disabled until verified.

## Request lifecycle
authenticated request -> server-side plan lookup -> price ceiling -> atomic reserve -> provider request with max tokens/timeouts -> measured actual cost -> settlement -> refund unused reserve -> immutable audit event.

## Pricing viability
For each plan: collected payment - payment processing - refunds/chargebacks reserve - taxes where applicable - compute - model inference - storage - bandwidth - support > target contribution margin.
Enforce tenant-level and platform-wide caps. Track p50/p95 unit costs, retries, tool loops, and abuse.
Use conservative worst-case prices, not average prices, for admission.

## Deployment
Local-first development; free hosting only within verified current quotas. Suspend billable features when quota/price verification fails. No guaranteed permanent free tier.

## Release gates
Security review, dependency audit, load tests, quota/credit race tests, webhook signature/replay tests, refund handling, data export/delete, rollback rehearsal, and operator sign-off.
