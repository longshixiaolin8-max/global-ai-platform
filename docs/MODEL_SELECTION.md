# Which AI model, and why

Models are chosen by evidence, in this order:
1. **Does it get our tasks right?** Measured with our own test sets, with separate examples for tuning and for reporting.
2. **Does it stay with the source text?** Our sentence check, plus an independent public ranking.
3. **What does a correct answer cost?** Price per token alone is misleading if answers must be repeated.
4. **May we sell it?** Licence and terms, read at the source.

## Default on the user's computer: Qwen 3.5 4B
Measured on 2026-12-22 with Ollama 0.40.23 on 4 CPU cores. Same questions for each model.

| Final set | Qwen 3.5 4B | Gemma 3 4B | Llama 3.2 3B |
| --- | --- | --- | --- |
| True sentences kept | **26 of 26** | 25 of 26 | 12 of 26 |
| False sentences caught | **22 of 22** | 15 of 22 | 19 of 22 |
| Right skill chosen | **14 of 14** | **14 of 14** | 9 of 14 |
| Correctly chose no skill | **7 of 8** | 4 of 8 | 5 of 8 |

Answers from files were measured on 11 questions for two models: both used the expected words in 7 of 8 and cited the right
file in 8 of 8. Gemma was not measured there.

The app selects the best installed model from this table until the user picks another.
Limits: the sets are small, written by the developers, and run once. Methods and limits were tuned on another set, but the
final set is not untouched: it decided that an extra checking question was dropped (no better), and it showed that a
second question about skills made Qwen worse (9 of 14), which the tuning set then confirmed.
 They compare these three models on these
two tasks, not general ability. Wrong answers on 0 of 22 false sentences still allows a true error rate of about 13%
(95% confidence, rule of three).

Several pages say that Qwen 3.5 4B has the Apache 2.0 licence, for example [Modal](https://modal.com/library/qwen/qwen3-5-4b).
We have not read the licence file itself; do that before selling a service with it.

## Search by meaning: EmbeddingGemma
Compared on 2026-12-22 with 24 tuning questions in several languages that avoid the words of the files, over 31 passages.

| Model | Right passage first | In the top 4 | Time per question | Download |
| --- | --- | --- | --- | --- |
| **EmbeddingGemma 300M (Q8)** | **20** | 23 | **17 ms** | 0.33 GB |
| Qwen3-Embedding 0.6B (F16) | 19 | 23 | 171 ms | 1.2 GB |
| Granite Embedding 278M (F16) | 17 | 23 | 27 ms | 0.56 GB |

It also separated related from unrelated questions most clearly. The files were tested as published on Docker Hub, not at equal
precision. EmbeddingGemma has Google's Gemma terms, not an open-source licence; read them before selling a service with it.
Granite is the fallback to consider if those terms do not fit.

## What research says, and what we use from it
- **Small checkers can be enough.** [MiniCheck](https://arxiv.org/abs/2404.10774) (EMNLP 2024) reports GPT-4-level fact checking against documents from a 770M model at about 400 times lower cost. We check each sentence with the local model instead of paying a large one. We have not tested MiniCheck itself.
- **Use an expensive model only when needed.** [FrugalGPT](https://arxiv.org/pdf/2305.05176) reports up to 98% lower cost, and [RouteLLM](https://lmsys.org/blog/2024-07-01-routellm/) over 40% lower cost than commercial routers at the same quality, on their own test sets. We do not expect those numbers here. What we use: free local models do choosing, searching and checking; cloud models only answer when the customer selects one.
- **Bigger is not always more faithful.** See the ranking below.

## Candidates for the first paid model
Not decided, because **none has been measured on our tasks**; that costs money and needs the owner's approval.
Share of summaries with unsupported claims, from the [Vectara ranking](https://github.com/vectara/hallucination-leaderboard)
(updated 2026-11-30, read on 2026-12-22):

| Model | Unsupported claims |
| --- | --- |
| gpt-5.4-nano | 3.1% |
| gemini-2.5-flash-lite | 3.3% |
| DeepSeek-V4.1-Flash | 4.2% |
| gpt-5.4-mini | 5.5% |
| gpt-6-sol | 6.5% |

Start with the first three. The ranking measures summaries only, not reasoning, languages or code. Before one is chosen:
run our final sets on it, read its price and terms on the provider's own page (price lists from other sites
contradicted each other), check where data is processed and whether it is used for training, and compare cost per
correct answer.
