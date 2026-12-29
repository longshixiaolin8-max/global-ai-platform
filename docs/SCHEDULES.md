# Tasks at a set time

A request that runs every day or on some days of the week, at a time of the person's own clock, and leaves its answer as a normal chat. It spends credit while nobody looks, so most of the rules below are about stopping.

State: the server part is done (0.103). There is no screen for it yet, so nobody can meet it in the app.

## Rules

| Question | Rule | Where |
|---|---|---|
| What can one run cost? | The app names a limit in whole cents before the task is saved: 1.5 times the most that one answer (and one search) can cost at that moment. Everything that a run holds and spends has to fit in it. A run that needs more, for example after a higher price, is not started | `taskLimit`, `within` |
| Who can use it? | With paid AI only customers who have paid. Not the free trial, which would be used up unseen | `POST /api/tasks` |
| How many? | 10 for each person, each at most once a day | `Schedules.add` |
| No credit, or over the limit | Paused at once, with the reason | `STOPS_AT_ONCE` |
| Other failures | Paused after three in a row | `MAX_FAILURES` |
| Nobody reads the answers | Paused when seven answers are unread | `MAX_UNREAD` |
| The server was off | What was missed runs once, however long it was | `#claim` |
| The server stops during a run | The answer is kept as far as it was written and costs what was used. After a crash the run is not repeated, because it may have cost something | `start`, `RunningAnswers.close` |
| Twice at once | The next time is saved before the work begins | `#claim` |
| Summer time | Each date has one run. A time that the clocks skip comes later by what they skip; of a time that comes twice the first counts | `schedule-times.mjs` |
| Many people at 8:00 | Three runs at once, one for each person. The others wait | `#startDue` |
| What it knows | The memory and the instructions of its project, like any chat, and the web if chosen. Not files, skills or earlier answers | `runTask` |
| Deleting | With the account everything goes. Without its project or its task an answer stays a normal chat | `db.mjs` |

## Interface

- `POST /api/tasks/price` `{content, model, useWeb, days, minutes, timeZone}` gives `{limitMicroUsd}`. `days` are digits, 0 for Sunday; `minutes` count from midnight.
- `POST /api/tasks` takes the same and the `limitMicroUsd` that was shown. If it has changed meanwhile: 409 `price_changed` with the new one.
- `GET /api/tasks`, `PUT /api/tasks/<id>` `{paused}`, `DELETE /api/tasks/<id>`. `?project=<id>` as for chats.
- Chats in the list have `unread: true` until they are opened.

## Not known

Never run with a real cloud model or search service. No email can be sent, so a person learns of an answer or a pause only in the app.
