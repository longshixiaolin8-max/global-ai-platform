# Good AI use, built in

People should not need to learn prompting. This page lists the methods we looked at, where they come from, and what
the app does with each. Read on 2026-12-24. "Measured" means on our own small test sets ([test report](../TEST_REPORT.md)).
Claude is a model made by Anthropic; its guides are written for Claude, so each method was judged again for the small
free models this app uses. This app is not connected to Anthropic.

## In the app
| Method | Source | In the app |
| --- | --- | --- |
| Let the AI interview you before a large task | [Claude Code best practices](https://code.claude.com/docs/en/best-practices) | **Ask me first**: up to three questions with replies to pick from. Measured: 21 of 34 unmentioned needs reach the answer, instead of 2 to 4 |
| Models see that a request is unclear, but rarely ask | [Knowing but Not Showing](https://arxiv.org/abs/2605.25284) | So the user presses a button; the app does not wait for the model to notice |
| Put repeated instructions in a skill, loaded only when needed | [Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | Skills, and **Write it for me**, which drafts one from a plain description. Measured against no skill, as the guide recommends: 125 instead of 105 of 132 checks (Qwen), 115 instead of 97 (Llama) |
| Send the smallest set of useful text | [Context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | One skill at a time, only matching passages, shortened long chats |
| Long material first, the question last | [Prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) | Passages come before the question |
| Show an example | Same guide, which suggests 3 to 5 | One example made the reply choices usable; more would slow a small computer |
| Do not rely on the AI to correct itself; use an outside check | [Huang et al.](https://arxiv.org/abs/2310.01798) | Reports are checked against the files, figures by ordinary code |

## Tried or considered, and left out
| Method | Why |
| --- | --- |
| Send the whole question [twice](https://arxiv.org/abs/2512.14982) | **Not worth the wait.** With artificial lists it helped Qwen (26 → 31 of 32), hardly Llama (23 → 24). With 20 ordinary questions about files Qwen was right 18 or 19 times either way, and the first word took more than twice as long |
| Repeat only the question, before and after the passages | Worse: 8 instead of 11 of 16 with Llama 3.2 3B |
| Quote the relevant lines first, then answer | No better with Llama 3.2 3B: 11 of 16 both ways. The Claude guide recommends it for long documents, which we did not test |
| "You are a world-class expert" | [Wharton's tests](https://arxiv.org/abs/2512.05858) found no reliable gain in accuracy from expert roles; [another paper](https://arxiv.org/abs/2603.20225) disagrees. Our prompts say what to do instead |
| "Think step by step" | [Small gains for ordinary models, little for reasoning models, and more time](https://arxiv.org/abs/2506.07142). We did not measure it |
| CRITICAL, MUST and other shouting | The Claude guide says to tone it down, because models then overdo the rule |
| Secret codes and leaked prompts | We found no evidence worth using, and copied prompts can belong to others |

## Not done yet
- Reasoning before the answer is switched off for local models, because it used up the whole answer. Whether it is worth the wait for hard questions was not measured.
- Everything here was measured on local models. A paid cloud model needs its own test.

## How the app itself is developed
Read on 2026-12-26: Anthropic's guides on [Claude Code](https://code.claude.com/docs/en/best-practices), [CLAUDE.md](https://code.claude.com/docs/en/memory),
[skills](https://code.claude.com/docs/en/skills), [writing skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices),
[long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) and [evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents),
the [tips of the Claude Code team](https://support.claude.com/en/articles/14554000-claude-code-power-user-tips), and search results for user tips in English and Japanese.
Whether these changes make development better was not measured.

| Advice | What we do |
| --- | --- |
| Give the AI a way to check its work; the team calls it the most important tip | `npm run check` gives one pass or fail. On its first run it found a test report that still named an old version |
| Start each session with a check, do one thing, leave a clean state, keep progress files | The `improve-app` skill, used in every development round |
| Short `CLAUDE.md`, only what the code does not show | 24 lines: commands, the owner's decisions, known traps |
| What must always happen belongs in a check or hook, not in a request | Version numbers are compared by the check, not by memory |
| Repeat trials, read the outputs, test when a feature should stay quiet | `improve-app/references/measuring.md`. Our wording comparisons had only one run each |
| Do not write long context files | Two studies ([1](https://arxiv.org/abs/2602.11988), [2](https://aclanthology.org/2026.realm-1.5/)) found little or no gain and higher cost |
| Let the AI write its own skills | [SkillsBench](https://arxiv.org/abs/2602.12670): curated skills helped (about 16 points on average), self-written ones did not. Ours is made from lessons of this project, and is to be shortened when a part does not help |
| Many agents at once | Left out: rounds are small, and parallel measurements spoil each other |
| "Magic words" such as "think hard" | Left out: the Claude Code guide says they are ordinary text |

The three studies could not be opened from the development computer. Their results are taken from search summaries.
