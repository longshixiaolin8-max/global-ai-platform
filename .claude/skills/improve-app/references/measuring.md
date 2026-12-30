# Measuring a prompt or a model

Small models react to wording in ways nobody predicts; most of our guesses failed. So measure, and distrust small differences.

1. **Look first.** Read 5 to 10 real outputs before guessing why they are wrong. Several "model mistakes" here were ours: a wrong grader, a field order, an unclear question.
2. **One change at a time**, against the current version, on the tuning questions. Include cases where the feature should do nothing.
3. **Repeat before believing.** With about 30 yes-or-no results, a difference of 2 or 3 is noise. Run a promising version and the current one three times each, and adopt only if the better one wins clearly in total and does not lose with the other model.
4. **Grade the result, not the way there.** Use ordinary code for grading where possible, and read the failures: each should look fair. If every version fails a question, suspect the question.
5. **Confirm once on new questions.** As soon as the answers to a final set were used to change something, it becomes a tuning set.
6. **Then run the whole feature** a few times, also on cases that should fail. A question that is good alone can be bad where the app asks it several times.
7. **Count the cost**: seconds to the first word and tokens, on a quiet machine.
8. **Write it into `docs/EXPERIMENTS.md`**, above all when it failed.

Practical:
- The machine can restart between rounds. Save each result as it arrives and let the script skip finished cases. Run long measurements in the background, one at a time.
- Do useful work that needs no model while one runs.
