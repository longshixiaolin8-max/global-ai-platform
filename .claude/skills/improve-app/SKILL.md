---
name: improve-app
description: Runs one development round on Global AI Platform, from choosing the work to a checked push and a short report. Use when asked to continue, improve or develop the app, when a scheduled round starts (自動開発, 続き, 改善), and when testing or changing a prompt or a model.
---

# One development round

One finished improvement per round. A small thing that works is worth more than three half-built ones, because the next round may start with no memory of this one.

## 1. Start from a known state
1. `git status`, `git log --oneline -5`, then the top of `STATE.md` and `ROADMAP.md`.
2. `npm run check`. If it fails, repairing that is this round's work.
3. Look at results of measurements that ran in the meantime.

## 2. Choose
Take the first that applies:
1. Something broken, unsafe or able to lose data.
2. Something a user would run into: try the app as a new user, on a phone width too.
3. An open question in `docs/EXPERIMENTS.md` or an entry under "Known debt" in `STATE.md`.
4. An idea in `docs/SIMILAR_SERVICES.md`, in its order. Add to that file what other services or their users teach, with the source.
5. The next step in `ROADMAP.md`.

Write down in one sentence what will be true when it is done and how that will be checked. If the only useful work left needs the owner, say so and stop the schedule instead of inventing work.

## 3. Build
- Write the check first and see it fail; a check that never failed may not check anything.
- Follow the code around the change. Do not add settings, layers or features nobody asked for.
- After two failed attempts at the same fix, stop and look for a different cause.

## 4. Check
- `npm run check` must pass. Never weaken or skip a test to get there.
- Run a new browser check three times by itself: one pass can be luck of timing. When you break the code on purpose to test a check, run it unbroken first, or every failure looks like a success.
- For anything visible, take a screenshot and look at it: English and Japanese, wide and narrow.
- Read your own diff once as a stranger who wants to break it: wrong input, another user's data, a lost connection, a restart.
- For sign-in, payment, deletion or other users' data, also use `/security-review`.

## 5. Record and push
- Update `CHANGELOG.md`, `STATE.md`, `PROJECT_STATE.json` and `TEST_REPORT.md`; `ROADMAP.md` if the plan changed.
- A lesson that would have saved time goes into `CLAUDE.md` in one line, if the code does not show it. Remove a line there that is no longer needed. If a mistake can be caught by `npm run check`, add it there instead: a check is not forgotten.
- Commit, push to the working branch, update the pull request, look at CI. Leave nothing uncommitted.

## 6. Report
Plain Japanese: what got better for users, what was checked with real numbers, what is not checked, what comes next, cost. Failures are named too.

## Prompt and model changes
Read [references/measuring.md](references/measuring.md) first.
