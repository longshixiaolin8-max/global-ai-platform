# What similar services teach

For ideas and for the complaints of their users. Their design, wording and assets are not copied. No advantage over them is claimed: nothing here was measured.

Looked at on 2026-12-29. **Only the page marked "read" was opened.** The rest comes from summaries of a web search, because most of these sites cannot be reached from the development environment. Check a fact at its source before using it in public text.

## What was found

| Service | Finding | Kind | Source |
|---|---|---|---|
| Poe | The price in points of a message rose without clear notice; the plan renewed without a reminder; refunds were refused | opinions of users, partly quoted by a competitor | [Trustpilot](https://ie.trustpilot.com/review/poe.com), [Zemith](https://www.zemith.com/en/learn/poe-review) |
| ChatGPT | At the limit, much of what was paid for is suddenly gone; the step to the next plan is very large | one user's post | [OpenAI community](https://community.openai.com/t/my-experience-with-chatgpt-free-plus-feedback/1386392) |
| ChatGPT | Text chat without a limit in the free plan, but limits for pictures and files; advertisements in Free and Go | press | [Engadget](https://engadget.com/2234173/chatgpt-free-features-2026) |
| ChatGPT | Go costs $8 a month in the USA | official | [OpenAI](https://openai.com/ms-BN/index/introducing-chatgpt-go) |
| ChatGPT | Projects, and scheduled tasks, also in the free plan (3 active tasks, at most once a day) | official | [Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt), [tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) |
| Claude | A page shows what is used and when the limit is reset. The length of a chat and the amount of use are explained as two different things. A larger plan counts at once. Tools and web search are named as what uses much | official, read | [Claude help](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work) |
| OpenRouter | Unused credit may expire after one year; a fee when credit is bought, none on the model prices | official | [OpenRouter](https://openrouter.ai/support) |
| NotebookLM | Every statement leads to the exact passage; a conversation to listen to is made from the files | reviews | [DigitalOcean](https://www.digitalocean.com/resources/articles/what-is-notebooklm) |

## What follows for this app

Plain chat is free elsewhere, and $8 is below our smallest plan. So the reasons to pay have to be work with one's own files, checked answers, the choice of models, and honest costs.

| Order | Idea | From | State here |
|---|---|---|---|
| 1 | Say on which day the next payment is taken and how much, and remind before it | Poe | Done in 0.97, inside the app. By email only if the operator switches on Stripe's own reminder |
| 2 | Say so when a model becomes dearer, before the next message | Poe | Done in 0.98 for the model that answers |
| 3 | Projects: chats, files and instructions that belong together | ChatGPT, Claude | Done: chats, files and reports in 0.99, instructions in 0.100. No memory of its own |
| 4 | A chat that is not kept and does not use the memory | general practice, not checked | Done in 0.101 |
| 5 | Tasks that run at a set time | ChatGPT | The server part is done in 0.103 ([rules](SCHEDULES.md)), the screen is missing |

Already here: the limit is not a sudden wall (low credit is announced, credit can be added), reports, pictures and the extras of a message name their highest price beforehand, sources lead to the passage, credit does not expire while the account exists.
