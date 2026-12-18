# V15 release-gate update

Implemented in branch: static English usage dashboard preview, deterministic cost-first task router, weekly/monthly summaries, profit policy, in-memory reservation prototype, and benchmark aggregator.

**No production claims:** the preview displays sample data only; routing uses configured estimates, not live verified provider costs; no authenticated usage endpoint; no durable atomic credit/quota ledger; no payment webhook; no real competitor evaluation.

Next: import and validate V14 application; add authenticated API with transactionally maintained usage and ledger; wire UI to server; use verified model price version and provider usage records; integrate with kill switch and margin alerts; run tests/CI and security reviews before any public launch.

Product principle: Optimize task success per dollar, not only cheapest model. Introduce measured task quality thresholds and fallback routing once evaluation evidence exists.
