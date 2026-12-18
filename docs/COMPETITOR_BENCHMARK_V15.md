# Competitor review and measurement plan — 2026-12-18

## Publicly advertised features, not independently verified outcomes
- Superbot: $20/mo Plus, 250M Superbot tokens, 22k any-model credits, 20 cloud-computer hours; free daily credits and scheduled runs. Source: https://superbot.gg/pricing
- Superbot advertises 72% code-chat and 84% multi-hop research, and 58-second median coding wall time. These are **vendor-published figures with caveats**, not a verified benchmark against this project. Source: https://superbot.gg/
- Perplexity Pro: $17/month on annual billing, deep research, model choice, Computer credits. Source: https://www.perplexity.ai/pro
- Cursor offers code-focused agents and model access; pricing and model surcharges must be verified from the official site before making numeric claims. Source: https://cursor.com/pricing

## Differentiation hypotheses
1. Transparent weekly/monthly quotas, model-level cost and reset timestamps.
2. Fail-closed profit protection; no surprise paid overages.
3. Local-first mode, portable export, auditable privacy.
4. Task-aware routing and evidence-backed research, rather than unsupported 'best AI' claims.

## Fair evaluation protocol
Use the same task IDs, exact inputs, allowed tools, timeouts, grading rubric, and hardware/network assumptions where applicable. Record timestamp, vendor/model/version, task category, success, wall time, provider billed cost, retries, and evidence. Run independent held-out coding and research tasks, plus latency and UX tests. Report confidence intervals and failure rates. Never compare a vendor's published percentage with our unrelated local fixture score as if it were a head-to-head result.

The `scoreRuns` module only aggregates supplied observations. No real competitor calls or comparative benchmarks have been executed in this PR.

## Next implementation priorities
Integrate intact V14 source and run baseline; connect authenticated usage dashboard; build durable ACID quota and credit ledger; add signed payment settlement; then perform controlled same-task comparisons. Production payments and paid inference remain disabled.
