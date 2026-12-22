# Test report — 2026-12-22 (0.18.0-alpha)

Environment: Linux, Node 22.24, 4 CPU cores, no GPU, Ollama 0.40.23. All values below were measured.

| Check | Result |
| --- | --- |
| `npm test` | 114 passed, 0 failed |
| `npm run test:browser`, Chromium with Llama 3.2 3B Q4_K_M | 12 of 12 steps |
| Ledger race: 4 processes, 160 attempts for 10 available holds (measured on 0.17) | exactly 10 approved |
| Ledger reserve + settle on disk, account with 5,000 requests (measured on 0.16) | median 1.5 ms, p95 2.8 ms |

## File search
Set: `test/fixtures/knowledge/cases.json`, English and Japanese. The developers wrote both the
questions and the search, so this is a regression check and not an independent benchmark.

| Group | Result |
| --- | --- |
| Questions using words from the file: right passage first | 15 of 15 |
| Unrelated questions: nothing returned | 6 of 6 |
| **Paraphrased questions: right passage in the top 4** | **1 of 6** |

One question each in Spanish, German, Chinese, Korean, Thai, Arabic, Hindi and Russian finds its file (part of `npm test`).

## Sentence check in reports, Llama 3.2 3B
`node server/e2e/claims.mjs llama3.2:3b`, one run. The developers wrote the sentences, in English and Japanese.
The prompt was chosen using the first set, so the second set is the fairer number. Both are small.

| Set | True sentences kept | False sentences caught |
| --- | --- | --- |
| Used to choose the prompt | 12 of 13 | 12 of 13 |
| **Written afterwards** | **6 of 9** | **8 of 9** |

## Real reports, Llama 3.2 3B
Read by the developer, not scored. Each took 42 to 64 seconds on this CPU.
- English and Japanese requests: mostly correct, with some sections empty because true sentences were rejected.
- Wrong sentence that passed the check: "refer to the user manual" for error E4, which the file does not say.
- Spanish request over a Japanese file: nothing about remote work or expenses could be confirmed.
- Request the files cannot answer: a report was still written, and now carries a warning. On 19 request and
  file pairs that warning question was right 15 times; all 4 errors missed related files.

## Answers from files, Llama 3.2 3B (measured on 0.17)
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
Reports from larger models or long files, a larger or independent question set, a native-speaker review of the Japanese interface, load with many users, power loss during a write, Safari and Firefox,
screen readers, Windows and macOS, HTTPS reverse proxy setup, independent security review,
any comparison with competitors.
