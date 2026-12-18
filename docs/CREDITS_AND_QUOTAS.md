# Customer-facing quota terminology

**2,000 AI credits does NOT mean 2,000 messages.** Credits are an internal consumption unit; the conversion must be published before selling any plan. Different models, tokens, tools, and research jobs may consume different credits.

Recommended UI labels:
- 'Messages used this week: 42 / 100'
- 'Premium requests used this week: 15 / 50'
- 'AI credits used this month: 700 / 2,000'
- 'Monthly credits remaining: 1,300'
- 'Next weekly reset: ...' / 'Next monthly renewal: ...'
- A clear pricing table: estimated credits per model/task, including variable token/tool charges and maximum charge.
- Explicitly state that weekly quota resets do not top up monthly prepaid credits.

A request must pass **all** relevant buckets and the profit-preserving worst-case cost gate. `evaluateUsageGate` is a pure preflight helper only. Production must atomically reserve both quota units and money under one transactional lock before calling any paid model, then settle or release both. Avoid double charging on retries; meter by provider-confirmed usage.

Credits are not cash, do not necessarily carry over, and are not a guarantee of message count. Define expiry, refunds, and legal terms before launch.
