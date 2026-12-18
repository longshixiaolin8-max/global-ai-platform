# Usage dashboard specification — V15

The user dashboard should display **used / allowance**, remaining, next reset timestamp, and progress bar for each bucket:
- Weekly messages or premium requests: calendar_week (Monday 00:00 UTC) or rolling_week (7-day intervals from trusted anchor).
- Monthly AI credits: calendar_month or billing_month anchored to subscription start.
- Separate usage counters for chat, coding, research, tokens, and billable cost. Do not present token counts as messages.
- Example: 'Weekly premium requests: 42 / 100 · resets 2026-12-21 00:00 UTC' and 'Monthly credits: 700 / 2,000 · renews 2027-01-01 00:00 UTC'.

**Reset means a new usage window**, not deletion of history or restoration of spent prepaid money. Maintain an immutable event history and monthly invoice reconciliation. The billing-month anchor is server-side and subscription-derived. Do not let clients change cadence, anchors, or counters.

A weekly allowance can refresh every week while monthly paid credit remains capped; BOTH constraints must pass admission. Distinguish calendar UTC, user-local display time, and billing timezone. Week/month rules must be shown in the plan description. UTC default avoids DST ambiguity.

## Production blockers
The usage-period module computes read-only summaries from trusted events; it is NOT an authorization ledger. Integrate with ACID transactional reservations, verified billing and provider metering before enforcing production quotas. Handle late-arriving usage events, refunds, plan changes, clock skew, and concurrent requests. The UI must use authenticated server-side endpoints and show refresh timestamps.
