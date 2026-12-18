# Research-to-product roadmap (2026-12-18)

## Evidence reviewed
- ReAct (Yao et al., 2022), https://arxiv.org/abs/2210.03629 : combine reasoning with tool actions and observations, not ungrounded text-only chains.
- Cursor agent best practices (2026), https://cursor.com/blog/agent-best-practices : agent harness = instructions + tools + model; tune via evaluation.
- Cursor long-running agents, https://cursor.com/blog/long-running-agents : plan before long execution and verify completion with independent checks.
- Cursor scaling agents, https://cursor.com/blog/scaling-agents : coordinating parallel agents is difficult; parallelism is not a free win.
- SWE-Bench Pro V2 (2026), https://arxiv.org/abs/2610.24206 : clean-room grading, contamination resistance, clear task definitions, independent adjudication.

## Engineering decisions
1. Prefer task-specific tools and observable outcomes over verbose hidden reasoning.
2. Use a single bounded agent for ordinary tasks; add specialized workers only after a measured win.
3. Gate autonomous external actions with permission scopes, sandbox, timeouts, budgets and user confirmation for irreversible actions.
4. Require real task-specific evaluation evidence and a conservative confidence lower bound before promoting a cheap model. New module: `eval-gated-router.mjs`.
5. Make every benchmark repeatable: pinned tasks, versions, harness, cost accounting, failure rates, hold-out sets.
6. Route to verified providers only after atomic cash/quota reservation; reject missing evidence rather than invent quality.
7. Maintain English-first UI, transparent weekly/monthly quotas, and clear model/task prices.

## Limitations
No published research demonstrates this project outperforms Superbot, Cursor, or Perplexity. `eval-gated-router` is pure policy logic; benchmark observations are not yet collected, and no model calls are made. A measured confidence bound is not proof of real-world reliability, especially under distribution shift.

## Next delivery milestones
P0 restore and integrate V14 sources, run CI and tests; P1 transactional ledger + signed billing webhook; P2 authenticated real usage dashboard and agent tool sandbox; P3 blinded benchmark suite and staged quality-driven routing; P4 paid beta only after budget/security review.
