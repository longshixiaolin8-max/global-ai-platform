# Profit-first unit economics policy (V15)

**Principle:** Only the verified *net collected amount* may fund a tenant's paid usage. Allocate reserves and target profit **before** allocating AI usage budget. This is a financial control, not a guarantee of profit.

## Formula (integer minor units)
protected_profit = max(minimum_profit, ceil(collected * target_margin_bps / 10000))

AI + other variable usage budget = max(0, collected - payment_fees - tax_reserve - refund_and_dispute_reserve - allocated_fixed_costs - support_reserve - protected_profit)

Reject nonviable plans or requests whose pessimistic maximum cost exceeds the remaining budget. No automatic paid overages.

## Worked example (hypothetical, not a verified provider quote)
- Customer payment: ¥2,000
- Payment processing: ¥80
- Tax reserve: ¥200
- Refund/dispute reserve: ¥100
- Fixed infrastructure allocation: ¥120
- Support reserve: ¥100
- Protected target profit: ¥600 (30% of collected)
- Maximum variable usage allocation: **¥800**.
- If forecast worst-case AI/tool spend is ¥500, only ¥300 remains for further requests.
- Actual profits can be lower due to chargebacks, taxes, exchange rates, outages and unmodeled costs.

## Required production implementation
1. Verify payment using signed, idempotent webhooks; handle refunds and disputes.
2. Obtain prices and currency conversion from trusted, versioned server-side configuration; account for tax treatment and settlement fees by jurisdiction.
3. Store credits in an ACID ledger; atomically reserve worst-case costs across concurrent requests; settle measured usage and refund unused reservations.
4. Include tokens, tools, retries, background jobs, storage, egress, and customer support. Recalculate on each request.
5. Apply tenant-level and global spend caps and a kill switch. Fail closed if prices, exchange rates, balances, or meter readings are unknown.
6. Monitor gross margin and contribution margin separately. Include cash flow timing and payout delays.
7. No external billable services or payment processing are enabled by this policy module.

## Release blockers
Do not market guaranteed profit or zero risk. Production requires independent tests for concurrency, webhook replay, abuse, refund clawback, and reserve reconciliation.
