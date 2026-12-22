# Test report — 2026-12-22 (0.17.0-alpha)

Environment: Linux, Node 22.24, 4 CPU cores, no GPU, Ollama 0.40.23. All values below were measured.

| Check | Result |
| --- | --- |
| `npm test` | 101 passed, 0 failed |
| `npm run test:browser`, Chromium with Llama 3.2 3B Q4_K_M | 10 of 10 steps, 3 consecutive runs |
| Ledger race: 4 processes, 160 attempts for 10 available holds | exactly 10 approved |
| Ledger reserve + settle on disk, account with 5,000 requests (measured on 0.16) | median 1.5 ms, p95 2.8 ms |

## File search
Set: `test/fixtures/knowledge/cases.json`, English and Japanese. The developers wrote both the
questions and the search, so this is a regression check and not an independent benchmark.

| Group | Result |
| --- | --- |
| Questions using words from the file: right passage first | 15 of 15 |
| Unrelated questions: nothing returned | 6 of 6 |
| **Paraphrased questions: right passage in the top 4** | **1 of 6** |

## Answers from files, Llama 3.2 3B
`node server/e2e/answers.mjs llama3.2:3b 8`, one run, 11 questions in 46 seconds.

| Measure | Result |
| --- | --- |
| Contains the expected keyword | 7 of 8 |
| Cites the right file | 8 of 8 |
| Says the files do not contain the answer | 3 of 3 |

## Bug found by the browser check
Stop sometimes left the model running: the partial answer was not saved and the request kept its
quota hold. Cause: Node's `fetch` can lose an abort after a garbage collection. Reproduced in
`test/server-abort.test.mjs`, which failed before the fix and passes now.

## Not tested
A larger or independent question set, load with many users, power loss during a write, Safari and Firefox,
screen readers, Windows and macOS, HTTPS reverse proxy setup, independent security review,
any comparison with competitors.
