# Test report — 2026-12-22

Environment: Linux, Node 22.24, 4 CPU cores, no GPU. All values below were measured.

| Check | Result |
| --- | --- |
| `node --test test/*.test.mjs tests/*.test.js` | 89 passed, 0 failed (66 existing, 23 new) |
| `server/e2e/browser.mjs`, Chromium with a real model (Ollama 0.40.23, SmolLM2 360M Q4_K_M) | 9 of 9 steps, 3 consecutive runs |
| Ledger race: 4 processes, 160 attempts for 10 available holds | exactly 10 approved |
| Ledger reserve + settle on disk, account with 5,000 requests | median 1.5 ms, p95 2.8 ms |
| Time to first token, 10 short prompts, SmolLM2 360M | median 53 ms |
| Generation speed, same prompts | median 54 tokens/s |

The model figures describe one very small model on one machine. They say nothing about answer quality or larger models.

## Not tested
Answer quality, load with many users, power loss during a write, Safari and Firefox, screen readers,
Windows and macOS, HTTPS reverse proxy setup, independent security review, any comparison with competitors.

## Expected failure
`Integrated application checks` in CI fails until the V14 source is imported. It was left unchanged.
