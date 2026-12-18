# V15 reservation integration gate

The in-memory ReservationLedger is a **unit-testable prototype only**. It must not be exposed as an HTTP API or used to authorize real provider spending. A crash resets balances; multi-instance deployment races.

Production requires a database transaction with row-level locking / atomic conditional updates for (tenant, currency, billing period), unique idempotency keys scoped to tenant, immutable double-entry events, payment webhook signature validation, dispute reversals, reservation expiry/recovery, audit trail, global budget, and a kill switch. Enforce cost ceilings on model tokens, tools, retries, and time. Do not treat successful reservation as proof of payment.

Suggested transaction: begin; verify trusted prepaid settled balance and plan price; lock tenant budget and global budget; insert reservation with unique key; decrement available amounts; commit. On completion, settle actual metered cost and release unused hold in a second transaction. Recover stale holds conservatively. Never retry a billable call solely because settlement failed.

No paid integration or deployment is enabled.
