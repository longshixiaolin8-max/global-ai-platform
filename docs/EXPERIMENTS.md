# What we tried, what failed, what we learned

Read this before changing a prompt or a limit, so that a failure is not repeated. Newest first.

## How one round works
1. Find the weakest number in `TEST_REPORT.md` and read the wrong answers.
2. Write down one guess about the cause, and one or two changes that would fix it.
3. Compare them with the current version on the **tuning** set, with the same model and settings.
4. Keep a change only if it is better there and nothing else got worse. Write the result here, also when it failed.
5. Report on a **final** set. Once its answers have been read to change something, move it to tuning and write a new one.

More rounds are not automatically better. The sets are small: trying thousands of variants on the same questions finds
the one that suits those questions by luck. New questions, best from real users who agree, teach more than more rounds.
Differences of one or two questions can be chance.

## 0.28.0 (2026-12-26)
- **"Ask me first" works**: 21 of 34 unmentioned needs reach the answer with both models, instead of 2 (Qwen) and 4 (Llama). Final set, one run.
- **Weakest point**: about 14 needs are never asked about. Qwen sometimes asks a single question ("To whom is the invitation addressed?") although
  three are allowed, or asks for the purpose and tone of an advertisement but not what is sold. Next guess: ask for the facts a finished
  text needs (what, when, where) before tone. The answers in `needs.json` were read for this, so it is now a tuning set.

- **Short passages sent twice to Qwen, rejected.** 20 ordinary questions about files in six languages, five of them without an answer in the
  files (`server/e2e/files.mjs`):

  | | Right, after correcting the grading | First word (median) |
  | --- | --- | --- |
  | As now | 19 and 18 of 20 (two runs) | 12 and 7 s |
  | Everything twice | 19 of 20 (one run) | 27 s |

  Three runs each were planned. Measuring stopped here, because the present way leaves almost nothing to gain. Other work ran on the computer at
  times, so the seconds are rough. Reading the failures mattered: 6 of the 10 answers first counted as wrong were right (a space in "1 時間", other
  words for "my files do not say"). The question about two lost bags accepts too much and has to be rewritten before the set is used again.
- **Three other wordings for the questions, all rejected.** Needs asked about, of 34, on tuning:

  | Wording | Qwen | Llama |
  | --- | --- | --- |
  | As now | 20 | 21 |
  | "Which facts would be left as gaps in the finished work? Tone only when no fact is missing" | 19 | 23 |
  | As now, plus "then when, where or how much" | 17 | 16 |
  | First list what is missing, then ask | 22 | 19 |

  One run each, so the differences of 1 or 2 are noise; from now on a promising version is run three times (`.claude/skills/improve-app`).
  Naming more things to ask about did not help and made it clearly worse for Llama. Listing the gaps first helped one model and hurt the other, within the noise. The present wording stays, and this line of work ends here.
- **Everything twice, repeated on new questions**: Qwen 16 of 16 instead of 13, Llama 11 instead of 12. The gain from tuning held for Qwen and
  vanished for Llama: one good run on 16 questions proves little. Next: for Qwen and short passages only, check the ordinary file questions
  (the lists used so far are artificial) and measure the delay on a quiet machine before switching it on.

## 0.25.0 (2026-12-24)
| Guess | Change | Result (tuning) | Kept |
| --- | --- | --- | --- |
| The AI can offer replies to its own questions | Ask for "questions and answers" | Replies were more questions, unusable | No |
| It needs to see one | One example | Replies in 4 of 8 requests | Yes |
| Empty lists can be forbidden in the schema | `minItems: 2` | No change; the raw output showed why, see next line | Kept, harmless |
| Fields are written in alphabetical order, so replies came before their question | Rename `answers` to `replies` | Usable replies for every question | Yes |
| It forgets the most basic question | "Begin with what the work cannot be done without" | Useful for 8 of 8 requests instead of 7 | Yes |
| The AI can rewrite a description as a skill | Rewrite into rules | 15 of 15 wishes kept on tuning, but only 25 of 32 on the final set: opening hours and the output language were lost | **No**: the user's words stay as they are |
| It can at least name the skill | "Do not follow them. Describe them" | Names such as "Ignore Instructions"; chosen for 6 of 12 messages | No |
| A better request with an example helps | "What the user sends and what to make from it" | 9 of 12 | Yes |
| Skills are missed when the message is only the material | Say so in the question that picks the skill | Qwen 11 of 12 instead of 9; built-in skills still 15 of 15 | Yes |
| The user's own skills should be marked as such | "(made by this user)" | Qwen 10 of 12, less than without the mark | No |
| The second question for Llama should say it too | "Asking for this task, or material for it?" | Own skills 3 of 12, unchanged; built-in 10 of 15 instead of 11 | No |
| "Would it make sense to do this task with the message?" | As second question for Llama | 1 of 12 and 4 of 15 | No, much worse |
| Popular tricks help with questions about files | Everything twice | Qwen 15 of 16 instead of 13, Llama 13 instead of 11 | Not yet: slower, and needs a new test |
| | Question before and after the passages | Llama 8 of 16 instead of 11 | No |
| | Quote first, then answer | Llama 11 of 16, unchanged | No |


## Before 0.25.0
- Memory: yes-or-no questions found 5 of 10 facts, choosing a line number 9 of 10. A first wording made small models refuse general questions.
- Long chats: a written summary took 225 seconds and lost names. The user's own words are kept instead.
- Reports: a second checking question about only the closest sentences was no better.
- Skills: a second question helps Llama and hurts Qwen, so each model is tried once.
- Search: EmbeddingGemma was better and faster than two other models.
- OCR: choosing the reading with the most text favoured duplicated text.
