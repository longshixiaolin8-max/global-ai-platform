# Next-generation architecture — V15 integration

## Product promise
An English-first AI workspace with transparent usage, evidence-backed model quality, and prepaid cost ceilings. Do not claim better-than-Superbot quality without independent same-task results.

## Unified admission pipeline
1. Authenticate user and resolve tenant/plan on server.
2. Read verified settled funds, refunds/disputes, fixed allocations, monthly incurred AI cost, and all active reservations.
3. Check weekly and monthly quota windows, without deleting prior usage events.
4. Choose a model meeting independently measured quality floor, verified worst-case price, task capability, and latency ceiling.
5. Atomically reserve BOTH usage units and worst-case money against tenant and global budgets. Refuse if unavailable.
6. Execute with hard token/tool/time/retry limits. Meter actual charges, settle and release unused hold. Handle errors idempotently.
7. Show used/remaining/next reset, estimated cost and plan in authenticated dashboard. Provide exports and deletion controls.

## Development status
The `decideAdmission` function combines existing pure policy components for testing. It is NOT a transaction, payment integration, provider call, authenticated endpoint, or live usage dashboard. No paid provider enabled.

## Critical production risks
- Concurrent requests must share one transactional ledger, not independent read/check/write.
- Provider worst-case pricing and FX may change; fail closed when stale.
- Refunds and chargebacks can remove settled funds after service consumption.
- Quality thresholds must be based on real measured results, not vendor marketing.
- Model calls may exceed expected cost unless token and tool limits are enforced.
- Never interpret a weekly reset as replenishing monthly cash.

## V14 blocker
The previously uploaded V14 ZIP could not be reopened as a valid ZIP in this environment. Recover an intact archive before claiming integrated app functionality.
