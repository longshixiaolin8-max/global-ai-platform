# Changelog

## 0.131.0-alpha — 2026-12-30
- **Terms, privacy policy and the page about the seller**, in English and Japanese, made from the operator's settings and the real prices. They are accepted at sign-up and again when they change. They are drafts: no lawyer has read them. Real payments are refused as long as no seller is named.
- **A forgotten password can be set by email**, and an email address is confirmed by a letter. The free trial asks for a confirmed address. No real letter was sent yet.
- Below every chat stands that an AI writes and can be wrong.
- **An installer for a server** (`deploy/install.sh`): app, HTTPS, daily backups, updates that are first tried on a copy of the data. `deploy/try.sh` tries it all in a container.
- For the operator: `ready` says what is still missing before real customers, `tell` writes to all customers, `alert` writes to the operator when something needs attention, now also a missing backup. `docs/LAUNCH.md` is the list of what only the owner can do.

## 0.130.0-alpha — 2026-12-30
- **A question about files no longer holds up everybody else.** On an imitated quarter of a core, others waited 1.2 seconds for a question about 20 ordinary files, now 0.15. The words of up to 1,000 passages are now picked out in small steps.
- **Choosing a skill automatically does not search the files again for each skill.** With 50 skills, a long chat and very many files it held up everybody for 4 seconds, and 18 on a quarter of a core; now 0.2 and 0.8. What is sent to the model and what is held are the same.
- Who stops an answer while the files are being prepared pays for no search in them.

## 0.129.0-alpha — 2026-12-30
- **The service does not get slower with every payment and answer.** For the first page of a visitor, the credit of a customer and every paid request the app added up all entries of all customers since the start. With 1.2 million of them, which 130 customers leave in a year (estimated), one visitor who opened the first page held up everybody for 8 seconds, and for 35 on an imitated quarter of a core. Now it is a thousandth of a second: the database keeps the sums itself, in the same step in which it writes an entry. An older database is taken over at the first start.
- `server/e2e/after-a-year.mjs` measures it over HTTP with a year of entries.

## 0.128.0-alpha — 2026-12-30
- **An answer takes a sixth of the traffic**: 11 KB instead of 64 for 500 tokens. Every word was sent in a packet of its own, and after each answer the whole list of chats was loaded again. Now the first word is sent at once and the others are collected for a tenth of a second, and only the newest ten chats are asked for. It helps people who pay for each megabyte, and a free server with a limit serves about three times as many customers (estimated).
- `server/e2e/traffic.mjs` counts what leaves the server, behind the real HTTPS proxy. The 283 KB for opening the app that 0.126 named in `docs/PUBLISHING.md` were wrong: counted without packing. A browser gets 84 KB the first time and 16 KB later.

## 0.127.0-alpha — 2026-12-30
- **A question about files no longer takes longer the more other customers there are.** The search read the index of everybody and then kept what belongs to the person: beside 200 others with a million characters each it held up the whole server for 0.15 seconds, on a quarter of a processor core for 0.66. Now it is 0.004 and 0.02, however many others there are.
- **What others upload hardly changes which passages are found.** How rare a word is was counted in the files of all customers; now only in the person's own. Beside ten others, another passage came first for 70 of 397 test questions; now for 3.
- The search index of an existing database is rebuilt at the first start: 6 seconds for 200 million characters, 24 on a quarter of a core. It needs a quarter more disk space than before.
- `server/e2e/many-customers.mjs` measures it.

## 0.126.0-alpha — 2026-12-30
- **Many people signing in at once no longer hold up everybody on a small server**: passwords are now checked one after the other. On an eighth of a processor core, ten people at once made all others wait up to 8 seconds, and answers of other customers broke off; now it is less than 0.4 seconds, and none broke off.
- **No payment for a connection that was just closing**: each paid request now has a connection of its own. Before, a question sent on an old connection could fail without an answer and still be charged with the most it could have cost.
- Large files have more time to be read (2 minutes, PDFs 3), because a small server needs it, and answers go before them.
- A file that is moved to another project is named as moved when the list shows it too, not before.
- `SMALL_MACHINE=0.25,1000` holds the app in the measuring programs on a part of a core; `server/e2e/everyday.mjs` measures ordinary use. `load.mjs` did not start any more and was repaired.

## 0.125.0-alpha — 2026-12-30
- **A long answer from a fast model no longer freezes the page**: every piece drew the whole answer again. An answer of 13,000 characters in 3,200 pieces held up the browser for 19 seconds when it came at once, and for 5 seconds at the speed of a fast cloud model; now for less than 0.1.
- **Answers with thousands of parts open at once**: 25,000 headings took 14 seconds, now 0.3. A table with more than 100 columns is shown as text; one with 8,000 held up the page for more than 40 seconds.
- **Strange files stop nobody else**: a text file of a megabyte of empty lines stopped the server for more than 20 seconds. Files are now read in a thread of their own, with limits for time and memory. An Excel file with 290,000 cells held up all others for 1.8 seconds, now for 0.3.
- After the last project was deleted, the window could change its buttons a moment later on a slow line. It now changes at once.
- Patterns that were slow on one sign repeated many times were rewritten, for messages, answers, skills and reports.

## 0.124.0-alpha — 2026-12-30
- **Deleting a full account no longer stops the server for everybody**: with 99 files of 200,000 characters nobody was answered for 50 seconds, now for less than 0.1. Deleting one such file took a second, now 0.04. The file is gone at once; its words leave the search index in the background, also after a restart.
- **A message in a very long chat, a question about many files and a report hold up others for less than half a second**, down from up to 1.1 seconds, and the first two are answered sooner.
- "Save everything" is sent in pieces instead of being put together in memory first. If it cannot be finished, the browser reports it.

## 0.123.0-alpha — 2026-12-30
- **Questions in other words or another language can be answered from very many files too** (more than 1,000 passages, about a million characters): a cheap cloud model first writes the words to look for, then reads the passages that hold them. How well a cloud model does this is not measured.
- **The price of that search is shown** before the message with very many files as well. It was charged, but not named.
- **One question no longer stops the server**: with 5,866 passages the search took 6 seconds, with 12,357 it took 46 seconds, and nobody else was answered meanwhile. Now it takes 0.2 to 0.3 seconds.

## 0.122.0-alpha — 2026-12-30
- **A phone on its side has room to read**: the message field and its buttons share one line, the choices stay closed until they are asked for, and the list of chats opens over the page.
- **What went wrong is seen there too**: in the lists of files, notes, skills, projects and tasks the reason stands beside the buttons, not at the end of the list.

## 0.121.0-alpha — 2026-12-29
- **A web search that finds nothing is no dead end**: the message names the words that were searched for, which the model may have chosen, and "Answer without the web" gets an answer with one click.
- **No search is paid for twice**: if the answer fails after the search, the same message can be sent again within ten minutes, also to another model, without a new search. The app says so.
- When a cloud model breaks off, the message now says what to do next.

## 0.120.0-alpha — 2026-12-29
- **Nobody pays for a search to say "thank you"**: for thanks, greetings and "shorter" or "in Spanish" about the last answer, neither the files nor the web are searched, also while the boxes are ticked. The answer begins sooner.
- An answer written again in other words keeps the sources of the one before, so [1] still leads to the same place.
- Everything else is searched as before, also "OK" and anything after a question of the model, because it can mean "yes, look there".

## 0.119.0-alpha — 2026-12-29
- **Projects, pictures and tasks after long use**: the reason why something failed and the button to close are always in sight. Projects and pictures can be searched when there are more than ten.
- "New project" and "New task" are at hand below the list, and the form takes the place of the list. Before, the form was below all entries. Without any entry it is there at once, as before.
- With 50 projects, 10 tasks or a full space for pictures this is said before the work.
- "See your tasks" leads to the task that has stopped. After "Save" and "Cancel" the entry is in sight again.

## 0.118.0-alpha — 2026-12-29
- **Memory and skills can be searched** when there are more than ten. The buttons for adding, the field for a note and the reason why something failed stay in sight, also with a long list.
- Deleting a note of the memory asks first, like all other deletions. Before, one tap removed it for good.
- Whoever already has 50 skills is told before writing another one, not after it.
- What was just saved comes into sight in a long list. With the keys, the place stays within what a search shows.

## 0.117.0-alpha — 2026-12-29
- **Photos from a phone** are made smaller and turned upright in the browser before they are sent: about a fifth of the size, without the place where they were taken. In a test with simulated photos the text in dim light was read much better.
- Photos with the same name, as many phones make them, are kept as "image (2).jpg" and so on. Before, the second one was refused.
- **When the line breaks**, a file is sent again by itself, up to three times, and never added twice.
- A photo in the format HEIC gets an explanation, if the browser cannot open it. Formats that it can open, such as WebP, are sent as JPEG.
- With many files, "Add files", the progress and the problems stay in sight. A photo that is still being read no longer says that it can be asked about.

## 0.116.0-alpha — 2026-12-29
- **Opens faster on slow lines**: the program is sent packed (84 instead of 298 KB) and only once, until it changes. Long lists and chats are packed too.
- **Large files over a slow line**: the server cut off everything that took longer than about a minute, so a photo from a phone could not be sent. A file may now take up to 20 minutes while more of it arrives; an account sends at most three at a time.
- While a file is sent, the page says how much has left. While the page itself loads, it says so instead of staying white.

## 0.115.0-alpha — 2026-12-29
- **Working without a mouse**: when a window closes, a line is deleted or the phone menu goes away, the keyboard keeps its place. Before, it often went back to the top of the page. "Skip the list" leads past a long list of chats.
- **Enlarged pages and low screens**: at 200% and 400%, and on a phone on its side, the list of chats is no longer pressed to nothing, and everything can be reached by scrolling.
- The size of letters that is set in the browser is used; the app had fixed it at 16 pixels.
- Copying an answer is announced to screen readers.

## 0.114.0-alpha — 2026-12-29
- **The search finds reports as well**, by their request, title, headings and sentences, in all projects. Sentences that were left out of a report are not found.
- With more than ten files, the Files window has a search by name.
- A search shows its results from the top, also if the list was scrolled down before.
- On a phone "New chat" and "New report" stand side by side, so the list below has more room.

## 0.113.0-alpha — 2026-12-29
Found by using the app like somebody who has 300 chats and 60 reports.
- **The saved copy of all data holds every report.** It left out all but the newest 100 without a word.
- **Reports no longer bury the chats.** The three newest are shown, the others with "Show more".
- Chats older than the newest 200 can be listed with "Show older chats". Before, only a search found them, and reports older than the newest 100 could not be reached at all.
- A search that finds more than 50 chats says so. It said "50 chats found".
- The menu on a phone has more room for the list, and a long name of a skill no longer squeezes the choice of the model.

## 0.112.0-alpha — 2026-12-29
- **A lower highest cost for reports about short files.** It was the same for one line as for a hundred pages. Now it counts only what there is to send. With the example settings the free trial is enough for one report about a page or two, which it never was before.
- If a file comes in after the cost was shown, the report does not start and the new cost is shown.
- Comparing the sentences of a report with those before is about ten times faster where there are many (35 to 3 ms for the hundredth sentence), with the same results. Other customers wait less meanwhile.

## 0.111.0-alpha — 2026-12-29
Found by using the app as a new customer, from the first visit to the plans, on a phone and a computer:
- "Start report" with too little credit seemed to do nothing, because the reason already stood further up. Now the button is answered where it was pressed; the same for pictures.
- The highest cost of a report was cut off on a phone. It has a line of its own.
- A first message that was refused left an empty "New chat" in the list. That chat is taken back; the server deletes it only if it holds no messages.

## 0.110.0-alpha — 2026-12-29
- **New chat from here.** Below every answer, a new chat can be made with everything up to that answer, to try another way. The first chat stays as it is. Sources, skills, a second opinion and the project come along. Not in a temporary chat, whose words must not come into one that is kept.

## 0.109.0-alpha — 2026-12-29
- **Said before the button.** Above the plans that can be bought stands now that they are paid every month until they are cancelled, that unused credit stays usable, also after that, and that used credit is not refunded. The last stood below all plans, the second nowhere.
- Next to extra credit: it is paid once, does not extend the plan and adds no messages for models without credit.

## 0.108.0-alpha — 2026-12-29
- **Check with another model.** Below the newest answer, another AI can be asked to look for mistakes in it. It gets the question, the passages and the answer. The highest cost is shown before, the real one after. Its opinion stays below the answer, also in the download and the export, and is marked as an opinion.
- The query for a web search is written with a short date instead of a long technical one.

## 0.107.0-alpha — 2026-12-29
- **Sign out on all other devices.** The account window says on how many other devices or browsers you are signed in, and signs them out with one button, without a new password.
- A task that was being written is still there after signing in again, as with notes, skills, reports and pictures.

## 0.106.0-alpha — 2026-12-29
- Deleted chats, files, notes and accounts are gone from the server's own files within about a minute. Before, their text stayed in the database's write-ahead file until that was written over, which could take long on a quiet server.

## 0.105.0-alpha — 2026-12-29
- Who uses the app stays signed in for up to 30 days instead of 14. Two weeks without use still end it, and so do signing out and a new password. A page that is only left open does not count as use.

## 0.104.0-alpha — 2026-12-29
- **Tasks at a set time have a screen.** Write a request, choose the days and the time, and each answer waits as a new chat. The most that one run and one month can cost is shown before a task can be saved.
- Answers that were not read yet are marked in the list of chats and counted next to "Tasks". A task that stopped by itself is named above the message field, with the reason.
- Tasks can be paused, changed and deleted. A changed task keeps its earlier answers.
- The list of costs names what was spent by tasks.

## 0.103.0-alpha — 2026-12-29
- The server can run a request every day or on chosen days, at a time of the person's own clock, and leaves the answer as an unread chat. Each run has a limit that was agreed to, and a task pauses by itself without credit, after repeated failures, or when nobody reads the answers. There is no screen for it yet. Rules: docs/SCHEDULES.md.

## 0.102.0-alpha — 2026-12-29
- Good news, such as a payment that has arrived, is no longer shown in red and announced like an error.
- On tablets and narrow windows, the choice of model and skill could be hidden or covered when every option was shown. The options now take a second line there, and "Ask me first" stays on one.
- English texts say "1 sentence" and "1 of 5 slides has" instead of "1 sentences" and "1 of 5 slides have".

## 0.101.0-alpha — 2026-12-29
- **Temporary chats.** A chat that is in no list, search or export and neither uses the memory nor suggests anything for it. It is deleted when it is left, when the page is loaded again or closed, on signing out, and at the latest a day after its last message.
- What stays is said in the chat: the cost, without the text, and that a cloud model's provider still receives the messages.
- The operator's backup leaves these chats out.

## 0.100.0-alpha — 2026-12-29
- **Instructions of a project.** Up to 500 characters, such as "Be polite and begin with the result", are in every answer of the project. While they are written, the app says about how much they add to each message with the chosen cloud model.
- "Ask me first" knows them too. Reports do not follow them, and the app says so.

## 0.99.0-alpha — 2026-12-29
- **Projects.** The chats, files and reports of one piece of work stay together, and answers and reports in a project use only its files. Files and chats that exist already can be moved into one. Deleting a project deletes nothing that was in it.
- Who uses no projects sees one more link in the menu, and nothing else changes.
- The search still looks through all chats and says in which project one is. The export names the projects.

## 0.98.0-alpha — 2026-12-29
- **A model that has become dearer says so before the next message.** The chat names the model and by how many percent a message can cost more than when the customer last used it, until they have read it. Lower prices are no news.
- Credit, the next payment and prices are looked up again when somebody comes back to an open page.

## 0.97.0-alpha — 2026-12-29
- **Nobody is surprised by a payment.** The plan shows the day and the amount of the next payment and how to avoid it. From a week before, the chat says it too, until the customer has read it. Before, the plan named only its last day, three days after the payment.
- The amount is left out when a discount, a tax on top or a planned change could alter it.

## 0.96.0-alpha — 2026-12-29
- **More of the chat is seen on a phone.** Model, skill, files and web search take one line below the message, which names what is chosen; a tap opens them. In an empty chat they stay open. The name of the model is no longer cut off.
- **Enter right after opening the page sends the message.** Before, nothing happened until the list of models had arrived, and nobody was told.
- `docs/SIMILAR_SERVICES.md`: what similar services and their users' complaints teach, with sources, and what follows for this app.

## 0.95.0-alpha — 2026-12-29
- **The plans can be compared at a glance.** Each says how many messages a day it is about enough for, with the model the person has chosen, both in short and in very long chats. What a whole month holds with each model, in reports and in pictures opens on request. On a computer all three plans fit on one screen.

## 0.94.0-alpha — 2026-12-29
- **A visitor learns what can be tried and what it costs before giving an address.** Before, the first page was a form to sign in, without a word about the free trial or a price. Now a browser that was never here is asked to create an account, and reads how many messages are free and where the plans start. A trial or a plan is named only while it can really be had.
- **A subscription that was cancelled stays cancelled** when Stripe reports an earlier payment late. The time of the payment counts now, not the time at which the report arrived.

## 0.93.0-alpha — 2026-12-29
- **"Ask me first" and the name for a skill survive a lost connection and are paid for once.** Before, the browser could send the request a second time by itself, and both were paid for. Now the page chooses an id, waits until it is connected again and gets the questions that were written meanwhile. Closing the window still stops the work.

## 0.92.0-alpha — 2026-12-29
- **Who comes back from Stripe's page sees whether the payment has arrived.** The page asked only once. If Stripe reported the payment a moment later, it went on showing the free plan and the buttons to subscribe, so that somebody could pay twice. Now it says that no payment is reported yet and not to pay again, looks every three seconds while it is open, and then says that the payment has arrived and what the credit is. This also works if a phone loads the page again meanwhile, and the next person at the same computer sees nothing of it.

## 0.91.0-alpha — 2026-12-29
- **A picture or a report is made and paid for once, however the connection breaks.** Before, whoever lost the connection just after asking saw "Cannot reach the server", asked again and paid twice. Now the page waits until it is connected again, finds out whether the request arrived, and shows the result or gives the request back. The browser chooses the id, so asking twice for the same thing starts it once.
- A picture that was finished while the connection was lost no longer stays "Being made…" for ever. A report that is being written is followed again also after a proxy answered in place of the app.
- The button of the report form works once per click.

## 0.90.0-alpha — 2026-12-29
- **Who is signed out while writing is told why and comes back to it.** After signing in again, the chat or report is open and the text is still there, also in a dialog. Before, the sign-in page appeared without a word.
- **The next person at the same computer finds nothing of the one before.** After signing out, text that was not sent, the list of files and pictures and more stayed hidden in the page, and a message that was not sent even appeared for the next person. Now the page is loaded again.
- A page that is looked at again asks who is signed in, so nobody writes into the account of somebody who signed in in another window.

## 0.89.0-alpha — 2026-12-29
- **An answer survives a lost connection.** Before, an answer ended when the connection broke, for example when a phone was put away: the customer paid for the whole answer, kept only its beginning or nothing, and paid again after sending the message once more. Now it is written to its end, saved, and appears when the page is connected or opened again. Only the button Stop ends it.
- A page notices a connection that is dead without saying so, as after a change of the network.
- A message that never arrived is put back, and the page says that it did not arrive.
- Customers are asked to check their internet connection, no longer whether the server is running.

## 0.88.0-alpha — 2026-12-29
- All pictures of an account can be downloaded as one ZIP file, under Pictures and next to the export under Account. Before, somebody who left had to save them one by one. The files carry their number, the start of the description and the day.
- The text about deleting the account now names pictures, too.

## 0.87.0-alpha — 2026-12-29
- A report or a picture that the credit or the free trial is too small for: the form says so when it opens, with both amounts and a button to the plans or to more credit. Before, a report was refused after the request had been written, without a way on. The plans open above the form, so what was written stays, and the message goes away by itself once more credit is there.

## 0.86.0-alpha — 2026-12-29
- The text about cloud models above the message field took seven lines of a phone all the time. It is now shown in full until the first message, then as one line that opens again. That line still says that messages go to the provider, that they use credit, and what each option that is switched on costs more.
- That text no longer shows below a report.

## 0.85.0-alpha — 2026-12-29
- Reports about long files: the plan was made from headings alone, and what stood below them was mostly missed. On a server without a local model, a cheap cloud model now first finds passages about the request, and the plan is made with them in view. In a last check with a local model in its place, 9 instead of 1 of 34 facts reached the writer. It is paid from the same limit that is shown before the report.
- A plan whose lists of lines became too long was cut off, and the report was lost. The lists now have an end.

## 0.84.0-alpha — 2026-12-28
- Pictures: customers describe one, see before what it costs at most, and pay the real cost from their credit. It is made in the background, can be downloaded and deleted, and only its owner sees it. A declined description costs nothing. Off until the operator adds a picture service (`docs/PAID_AI.md`). Tried with a stand-in only; no quality was judged.
- The plans say for how many pictures the credit is enough at least.

## 0.83.0-alpha — 2026-12-28
- Customers can change their plan while the subscription runs, on Stripe's page. A larger plan starts at once for its price less the unused part of the month, a smaller one with the next payment. Before, a payment for such a change would have counted as the smallest plan. Off until the operator has set up Stripe's page (`planChanges`). Tried with a stand-in only.
- The notes under the plans are easier to tell apart.

## 0.82.0-alpha — 2026-12-28
- Files are found by meaning and across languages without a local model, too: the operator's cheap cloud model (`helper`) reads the main words of the files and names the passages, at its real cost. The message box says before what that costs at most. With a small local model in its place, the right passage was found for 16 of 24 questions in other words, instead of 3. No cloud model has been measured.

## 0.81.0-alpha — 2026-12-28
- Long chats with a cloud model cost less when the messages follow quickly: the app uses the provider's cache and passes the discount on. Calculated, a chat of 20 quick messages costs 55 to 58% less. A cache that would not be read again is not asked for. Tried with a stand-in only; the settings need two more prices.
- Discounts that compatible providers report as `cached_tokens` go to the customer, too.

## 0.80.0-alpha — 2026-12-28
- Suggestions for the memory without a local model: a customer can switch them on under Memory, where the highest cost is shown. The operator's cheap cloud model (`helper`) then reads each message once, at its real cost. Off from the start. Tried with a stand-in only.
- A message whose answer is made again or continued is not read a second time for a suggestion.
- Switches that can do nothing on a server are not shown there.

## 0.79.0-alpha — 2026-12-28
- "Ask me first" and the name and description of a skill now work without a local model: the operator's cheap cloud model (`helper`) does them at its real cost. The page says before what it costs at most, and after what it cost. Tried with a stand-in only.

## 0.78.0-alpha — 2026-12-28
- "Automatic" as the skill now works without a local model: one cheap cloud model, chosen by the operator with `helper`, names the skill for all chats, also when a more expensive model answers. The message box says before what that costs at most. Tried with a stand-in only.
- Where no model can choose, "Automatic" can no longer be selected. Before, it did nothing without saying so.
- If the cloud model does not answer after a skill was chosen or a total was prepared, the message no longer speaks of the highest possible cost: only the preparation was charged.

## 0.77.0-alpha — 2026-12-28
- Who stops a cloud answer now pays what the model really used, not the highest possible cost. The app stops at once for the customer and reads the rest unseen, until the provider reports the use. The credit shown follows by itself.
- An answer that breaks off costs its real input and at most the longest output, where the provider says the input first (Messages API). This also holds for the calls of reports, calculations and searches.
- The list of credit use marks these amounts as the highest possible ones, too.

## 0.76.0-alpha — 2026-12-28
- Claude models can be connected through Anthropic's own Messages API (`"api": "anthropic"`), because its OpenAI-compatible interface is not meant for production. The other interface stays. Tried with a stand-in only.
- A message that the provider declines says so, keeps no half answer, and costs only what the provider bills.
- A cloud model that ends without an answer is charged at its real cost and says so. Before, the message spoke of the highest possible cost.
- A second, higher price for long inputs (`longPrompt`) is held and charged. Without it, long chats with Claude Haiku 5.5 could have cost more than was taken from the credit.

## 0.75.0-alpha — 2026-12-28
- Answers from the web with links to their sources, for customers with credit who tick "Search the web". The price of the search is shown before; search and answer are one line in the list of what the credit was used for. Off unless the operator sets a search service. Tried with stand-ins only.
- The search service gets a short query, never the chat. The app opens no pages itself.
- Prices and terms of three search services are compared in `docs/PAID_AI.md`.

## 0.74.0-alpha — 2026-12-28
- Exact totals over tables no longer need a local model: the cloud model a customer has chosen prepares them, at its real cost and only with credit. The operator allows it for each model with `tables`. Tried with a stand-in, not with a real cloud model.
- The answer is held first, so little credit never costs somebody the answer. A total that was paid for is always used, also in a chat that is full.
- An answer and its calculation are one line in the list of what the credit was used for.
- A report that is running no longer takes the place of a chat at the limit for messages at the same time, and the other way round.

## 0.73.0-alpha — 2026-12-28
- The example settings set aside enough tax for every country of the EU (27%), and fees that include Stripe as the seller, who handles sales taxes. Light then has $2.37 of AI credit instead of $3.80, about 330 short messages with the strong model (estimated).
- New settings for what no payment sets aside: `monthlyCostsCents` (a domain, a server) and `disputeFeeCents`. Free trials are paid only from what is left after these, disputes and refunds.
- `node server/operator.mjs refund <charge>` says how much can be given back without paying for used AI; `status` shows what is left for the operator.
- The plan dialog says before the payment that used credit is not refunded, except where the law gives that right.

## 0.72.0-alpha — 2026-12-28
- How many customers a free server holds, measured with `server/e2e/load.mjs`: 400 answers at the same time on one processor core, all stored and charged once. The disk is the first limit, at about 700 customers for a year (estimated).
- When the profit pays for a larger server, and which refunds and taxes would turn it into a loss: `docs/PAID_AI.md`, checked by a test.
- The operator's status command shows the size of the database and the space left, and warns before the disk is full.

## 0.71.0-alpha — 2026-12-28
- The example settings use a free server and two models, an everyday one and a strong one. All that is saved goes to the customers: Light has $3.80 of AI credit instead of $2.80, enough for about 540 short messages with the strong model or 10,000 with the everyday one (estimated).
- A test works out the numbers in `docs/PAID_AI.md` from the example file.
- Free servers compared, and the app's memory measured, in `docs/PUBLISHING.md`.

## 0.70.0-alpha — 2026-12-28
- Three paid plans, each with its own price, credit and share of profit. The amount of a payment tells which plan it is for.
- The free trial is paid from a share of the profit that customers have already brought, not by the operator. Without customers there is no trial.
- The example settings allow 7% for payment fees instead of 4% and 30 cents, which was less than Stripe's Japanese price list asks for a payment in dollars.

## 0.69.0-alpha — 2026-12-28
- Free trial of the cloud models: a new account can send its first few messages without paying. It starts with the first message, once for each account, and says what it is still enough for. The operator sets the amount and a limit for all trials of a month; without these settings there is no trial.

## 0.68.0-alpha — 2026-12-28
- Without a local model, as in production, the start page says at once that answers need the paid plan and leads there. Free messages that no model could answer are no longer promised, and errors no longer point to a free model that is not there.
- Reports about short files: the plan is made from all lines instead of only the first, and each section is written from the lines planned for it. That leaves out invented headings and sentences that only fill space.
- The language of a request is found by the program where possible, which saves one paid call for each report.

## 0.67.0-alpha — 2026-12-28
- A report names the parts of your request that the AI found nothing about in your files ("parking; opening hours"). Only for requests that list things, only if the files fit into one reading of the model, and only if they are in the language of the request. It takes about 10 to 45 seconds more with a local model on 4 CPU cores.
- This comes last: if the model fails at it, the money for a paid report is used up or the time is over, the finished report is kept.

## 0.66.0-alpha — 2026-12-28
- Remarks such as "there is no information about parking" no longer get into the text of a report. They are often wrong, and headings for which nothing was found are named by the app itself. What the file itself denies ("there are no toilets") stays.

## 0.65.0-alpha — 2026-12-28
- Reports about short files repeat themselves less: a sentence that says an earlier one in other words is left out ("the rent must be paid by the 3rd" after "the rent is due on the 3rd"). In 18 new reports by three local models it left out 28 of 54 repetitions and nothing else. Such a sentence is also no longer checked, which saves a few seconds.

## 0.64.0-alpha — 2026-12-28
- The plan dialog says what a month's credit is enough for, per cloud model: about how many short messages, how many messages in very long chats, and at least how many reports. Before, a customer saw only "$7.90" and could not know what it buys. The numbers are worked out from the operator's prices; they are estimates, not measurements.
- Japanese: one text said サインアウト where the button says ログアウト.

## 0.63.0-alpha — 2026-12-28
- Deadlines in files are worked out by the app: for "payable within 21 days of the invoice date" the model is told the day and how far away it is, if the same passage gives the date it starts from. Before, models often counted wrong or only repeated the sentence.
- Fixed: "in 45 Tagen" and similar forms in German, Czech, Finnish and Hungarian were not understood as a number of days.

## 0.62.0-alpha — 2026-12-28
- Questions about dates that stand in files ("how many days until my contract ends?", "on which weekday is the meeting?") are answered right much more often: the app counts the days and tells the model beside each date with a year. Sources and quotes still show the file as it is. Chats only, not reports.

## 0.61.0-alpha — 2026-12-28
- A report says apart which sentences of the AI were left out and which were replaced by a sentence of the file. Both were counted as "left out" before, so a report seemed to miss more than it did. Older reports stay as they are.

## 0.60.0-alpha — 2026-12-28
- Reports point out mistakes in the user's own file: a weekday that does not fit its date (only if the year is given), or a calculation with a wrong result. Reports written before this version have no such notes.
- A sentence of the model with another weekday or another result than the file is no longer left to the model's own check: the app refuses it and quotes the file instead.

## 0.59.0-alpha — 2026-12-28
- "Write the rest" also works with a cloud model. It is asked for the unfinished line once more, as in 0.58; everything that is sent is held from the credit first, and the real cost is taken. A reply that does not repeat the line is kept as a new paragraph, because the customer pays for it.
- The parts also fit together when a model begins with an earlier line (the head of a table), leaves out the beginning of the line, or writes it in capitals.

## 0.58.0-alpha — 2026-12-27
- "Write the rest" now works with models that start a new message instead of going on with their own text, such as Gemma 3 in Ollama. They write the unfinished line once more, and the program cuts off what is there already. If the model writes something else, the answer stays as it was and nothing is counted. Before, "I cannot provide a translation" could stand behind half an answer.

## 0.57.0-alpha — 2026-12-27
- A weekday that does not fit its date ("Tuesday, 28 December 2026") is named below the answer, with the day from the calendar, also in chats saved earlier and in downloaded chats. The app counts; no model is asked. Dates in the languages of the date help, Japanese, Chinese and Korean; ranges and unclear dates are left alone.
- With the next question, the model is told about the wrong weekdays of its earlier answer, as it already was about wrong sums.

## 0.56.0-alpha — 2026-12-27
- `node server/operator.mjs status` shows how many accounts pay and lists what needs a person with access to Stripe: payments without an account, charges and subscriptions of deleted accounts, two subscriptions of one account, and payments that left no credit. Before, the first two were only in the server log and the others nowhere.

## 0.55.0-alpha — 2026-12-27
- The app understands Stripe's news about subscriptions. After a cancellation the plan dialog says that there are no further monthly payments and how long the paid plan stays, and deleting the account asks for no confirmation any more.
- A subscription that still runs after its payment was refunded or failed is not offered for sale a second time, and is not forgotten when the account is deleted.
- Operators must add three events to the webhook, see docs/PAID_AI.md. Without them everything works as before.

## 0.54.0-alpha — 2026-12-27
- With little credit left, a long chat with a cloud model is shortened to what the credit covers. Before, the message was refused: with an expensive model and a long chat that could happen with a quarter of a month's credit unused. The answer says that older parts were left out.
- At the start, the server names cloud models whose messages can hold more than a tenth of a month's credit, so that the operator can lower their contextTokens.

## 0.53.0-alpha — 2026-12-27
- Deleting an account with a running subscription now needs the confirmation that it was cancelled. Before, only a hint said so, and Stripe would have gone on charging for an account that no longer exists.
- Customers see that their credit is low when less than a tenth of a month's credit is left, only next to a cloud model.
- A message refused for too little credit says what it could cost, what is left, and that long chats and files cost more.

## 0.52.0-alpha — 2026-12-27
- "Where your credit went" in the plan dialog: every chat answer, report, payment and refund with time, model and amount. The amounts add up to the balance. An entry says so when the highest possible cost was taken because the provider reported none.
- The export of an account holds the whole list; the dialog shows the newest 50 entries.

## 0.51.0-alpha — 2026-12-27
- Offered on the internet, the app no longer tells customers about "this computer", Ollama or `npm install`, which they cannot do anything about. They read where their text goes ("the server of this service") and, without a model, that the problem is on our side. On your own computer the texts are as before.
- Texts about credit say "a model that uses no credit". The report dialog names the model and that a report counts as 10 messages.

## 0.50.0-alpha — 2026-12-27
- Paying customers can have a report written and checked by a cloud model. The choice stands in "New report" with the most it can cost, and the finished report says what it did cost. Models on the server's computer work as before.
- Every call is held and paid on its own, so a crash or a cancelled report takes at most one call too much, and switching paid AI off stops a running report. A busy provider is asked again without cost.
- A cloud model that cannot be reached at all no longer takes its highest cost from the credit, also in chats.
- Only models that the operator marks with `"reports": true` are offered.

## 0.49.0-alpha — 2026-12-27
- A small free plan and a paid plan, for an operator who offers the app to customers. The first subscription payment brings the higher message limits and the credit for cloud models at once; a full refund or the end of the paid month takes the limits away. The limits stand in the operator's settings (example: 20 messages a week free, 500 paid). On your own computer nothing changes.
- "Plan" shows both plans side by side. Who has used up the free messages, or picks a cloud model without a subscription, gets a button that leads there.
- Subscribers no longer see "Subscribe", which could have started a second subscription. They can buy extra credit once instead, if the operator offers it.
- A payment that names no customer is written to the log instead of being dropped silently.
- Plans, menus and invitations get the right weekdays: the model now receives the days of the weeks the request is about, and a list such as every Tuesday in January. On 12 new requests Qwen 3.5 4B got 10 right instead of 3, and Llama 3.2 3B 9 instead of 4.

## 0.48.0-alpha — 2026-12-27
- Local models calculate right far more often. The app reads along: when a model writes "50,000 + 53,000 = 340,000", it is stopped, the right result is put there, and it goes on from the right number. On 12 new everyday questions Qwen 3.5 4B got 10 right instead of 7 and Llama 3.2 3B 7 instead of 2, in about the same time. A right number, an empty "5 + 3 = ___" or anything unclear is left alone.
- Works only with models that go on from their own unfinished text; the app tries that once for each model. Gemma 3 in Ollama does not, so its wrong totals are still corrected below the answer. Paid models are not stopped, because every new start would cost the customer.

## 0.47.0-alpha — 2026-12-27
- The app checks the calculations that an answer writes out, such as "50,000 + 53,000 + 52,000 = 165,000". If one is wrong, the right result stands below the answer, in the downloaded chat, and is told to the model with the next question. It needs no AI and costs nothing, works with every model and with 1,234.50 as well as 1.234,50, and says nothing where a calculation could be read in two ways. In a test with three small local models 28 of 72 answers to everyday calculations were wrong; 21 of them got a correction.
- Reports no longer count remarks such as "There is no specific deadline mentioned" as confirmed sentences.

## 0.46.0-alpha — 2026-12-27
- Sections of a report that are about something else than the request, such as travel insurance in a report on an error of the coffee machine, now stand folded at the end under "Probably not about your request". Nothing is deleted. In a test with 16 new reports by two small local models, 16 of 28 such sections were moved and none of the 29 that fitted.
- They no longer count when the app decides whether to warn that the files may not cover the request.

## 0.45.2-alpha — 2026-12-27
Found by reading 39 reports from our own tests, in which 50 of 124 headings had nothing below them:
- A report no longer shows empty headings. What was planned but could not be confirmed is named in one line at the end; what only repeats an earlier section is not mentioned.
- A section planned twice from the same parts, such as "Returns" and "Returns (summary)", is written once.
- Remarks of the model such as "The provided passages contain nothing about roses" are no longer counted as confirmed sentences.

## 0.45.1-alpha — 2026-12-27
- Reports warn less often without reason that your files may not cover the request. The finished report is judged as a whole. In a test with new requests, Qwen 3.5 4B warned about none of 5 reports that fitted and all 3 that did not, Llama 3.2 3B about 1 of 5 and 2 of 3.
- If the model does not give a usable plan for a report, the second try is less strict instead of the same again.
- While a report is written, the seconds passed are shown, and the keyboard stays on "Cancel report".

## 0.45.0-alpha — 2026-12-27
Found by making a report, a skill and deleting an account as a new person:
- A report about "this year", "last month", "next week" and the like contains only that time. The program works out the exact days and takes out sentences that name another time before the model sees them. Before, last year's sales stood in a report about this year. The report says which days it used and how many sentences it did not use.
- If the files say nothing about that time, the report ends at once, says why and uses no messages.
- After deleting an account, the app says that it was deleted. The report window says that a report can take several minutes.
- German dates such as "3. Februar" no longer cut a quoted sentence in two.

## 0.44.0-alpha — 2026-12-27
- "Write the rest" appears under an answer that was cut off, because it reached the length limit or you stopped it. The answer goes on from the very place, in the middle of a sentence, a list or a table, with the same files and source numbers. It counts as one message.
- Only models on this computer can do this. They can also finish an answer that a cloud model began, at no cost.

## 0.43.1-alpha — 2026-12-27
- The first words of an answer come sooner after a break: the app loads the model while you type. From a model that was not in memory, Qwen 3.5 4B took 4.9 seconds instead of 7.9 after the message was sent, Llama 3.2 3B 1.5 instead of 6.6. It uses no messages of your allowance and never happens for a cloud model.

## 0.43.0-alpha — 2026-12-27
Found by using the app as a new person, on a phone in Japanese and on a wide screen in English:
- The first screen offers what the app can do: ask about files, write a report, tell the AI what to remember. On a phone these were hidden in the menu.
- The sign-in page says what the app is.
- The skill choice says "No skill" instead of a bare "None", which had no label on a phone.
- The Files window is short. Which files work and what happens to them is one tap away.
- "This computer" became "the computer that runs this app" where it says where messages and files stay, because it is wrong on a phone.

## 0.42.2-alpha — 2026-12-27
- "Translate this into German" or "answer in Spanish" works far more often with the small model Llama 3.2 3B: 16 of 20 new test questions instead of 11.
- The measuring scripts now use the very instruction the app gives to models, instead of nine copies of it.

## 0.42.1-alpha — 2026-12-26
- If you change the language in a chat, or ask about a file in another language, the AI answers in the language of your question. Before, Llama 3.2 3B went on in the old language in 10 of 24 tests of the first kind.

## 0.42.0-alpha — 2026-12-26
- The AI knows today's date where the user is. Before, it said that it could not know, or guessed.
- Questions such as "Which date is it in 45 days?", "How many days until 9 April?", "How old am I?" or "next Tuesday" get exact days, worked out by the program, in many languages.

## 0.41.1-alpha — 2026-12-26
- A question that only looks something up in a table waits about half as long before the answer starts (this step took about 7 s on the test machine; before, 14 s, timed with one question).
- A downloaded chat contains calculated results, how they came about, and the note about tables that were seen only in part.

## 0.41.0-alpha — 2026-12-26
- .csv and .tsv files are read as tables, like Excel sheets: every part names its columns, sources name the rows, and totals are calculated by the program. Delimiter, decimal sign, thousands and the order of day and month are worked out from the file; what stays unclear is kept as text.
- Reports name the rows of Excel and CSV sources, and say so when they saw only some rows of a longer table.
- A sheet with very many columns no longer takes long to read.

## 0.40.0-alpha — 2026-12-26
- Sums, counts, averages, highest and lowest values of an Excel table, also for each group and with conditions, are now calculated by the program over every row. A local model only picks what to calculate from fixed choices.
- The result is shown under the answer with how it came about: column, conditions, number of rows. Rows that already hold totals are not counted twice, and amounts in different currencies are not added.
- Needs Qwen 3.5 4B. Llama 3.2 3B and Gemma 3 4B picked wrong calculations too often, so without Qwen the note from 0.39.0 stays.
- Excel files that were added earlier have to be added again for this.

## 0.39.0-alpha — 2026-12-26
- An answer that saw only some rows of a longer Excel table says so and warns about its sums, counts and comparisons. Measured reason: asked for totals, both local models stated wrong ones with confidence.
- Sources of Excel answers name the rows, for example "sheet 1, rows 43–55".

## 0.38.0-alpha — 2026-12-26
- Excel files (.xlsx) can be added. Dates, percentages, currencies and units are read the way they are shown, and results of formulas are used. No new package is needed.
- A long table is kept in parts that each repeat the names of the columns and say which rows of how many they hold, so the model knows what a figure means.
- The window behind a source shows tables from Word, PowerPoint and Excel as tables.

## 0.37.0-alpha — 2026-12-26
- PowerPoint files (.pptx) can be added. Titles, text, tables, SmartArt, the numbers behind charts and speaker notes are read, and an answer names the slide it comes from. No new package is needed.
- Files with a password, the old .ppt format, damaged files and slides without text each get a clear message.

## 0.36.0-alpha — 2026-12-26
- Follow-up questions about files work. After an answer from a file, "And how do I fix that?" or "いつまでに？" now still gets the passage that answer came from. Before, only the words of the new message were searched, which mostly found something else. Right answers on our own 18 follow-ups: Qwen 15 instead of 5, Llama 12 instead of 4. Needs EmbeddingGemma.
- A question that stands on its own, or is about something else, is searched as before.

## 0.35.1-alpha — 2026-12-26
- Reports say each thing once. A small model repeated the same fact in several sections; ordinary code now leaves out a sentence when an earlier one already says all of it. One different word, figure or "not" is enough to keep it.
- A section whose facts are all written above says so. Before, it would have said that the files have nothing about it.
- Lines of the request such as "Section: …" and the word "NONE" no longer appear as sentences of a report.

## 0.35.0-alpha — 2026-12-26
- The built-in skills were compared with no skill for the first time. Five are clearly better together: 125 instead of 105 of 132 checks with Qwen, 115 instead of 97 with Llama.
- Email replies: the skill was rewritten. It writes as the other person less often, no longer adds a list of gaps, and is ready sooner (15 instead of 42 seconds with Qwen on 4 CPU cores).
- Removed: the code review skill. Four versions were no better than simply asking, and made the wait longer. Code can be checked as before by asking for it.

## 0.34.1-alpha — 2026-12-26
- Phone: the text of a skill or note has the whole width; it was squeezed into a column of three or four characters.
- The links at the foot of the menu have room between them. In Japanese they were 2 pixels apart.
- "New report" without any files says why inside the window that opens. The reason was hidden behind it.

## 0.34.0-alpha — 2026-12-26
- One chat can be downloaded as a Markdown file that reads well anywhere, with the sources of each answer and the name of the chat as file name.
- On a phone, the actions for a chat are behind "⋯", so its title can be read.
- Decided against sending the passages from files twice to Qwen (`docs/EXPERIMENTS.md`).

## 0.33.0-alpha — 2026-12-26
- Fixed: switching memory off held only for one browser. On a phone the notes were still sent, and another person at the same computer got the choice of the one before. The switches now belong to the account, and the server obeys them whatever a page asks for. A choice made earlier is carried over.
- The export of an account includes the two switches.

## 0.32.0-alpha — 2026-12-26
- Questions about files: the passages found appear at once and can be opened while the model is still reading them. Before, the page only said "Thinking…", for about 20 seconds with Qwen 3.5 4B on 4 CPU cores.
- Any wait longer than a few seconds shows how long it has taken.
- For developers: `server/e2e/files.mjs` compares two ways to send ordinary questions about files.

## 0.31.0-alpha — 2026-12-26
- Fixed: behind an HTTPS proxy, all visitors shared one sign-in limit, so a few wrong passwords could lock out everybody. Each visitor now has their own, and invented addresses do not get around it.
- For developers: `npm run check` says with one command whether a change may be pushed. `CLAUDE.md` and the `improve-app` skill hold the lessons so far for the next rounds.
- `docs/PUBLISHING.md` describes HTTPS, backups and what is still open before a launch. Nothing has been published.

## 0.30.0-alpha — 2026-12-26
- Operators can copy the whole database while the server runs: `node server/operator.mjs backup <file>`. The copy is checked before it counts.
- Screen readers: headings in answers now follow the title of the chat without a gap.

## 0.29.0-alpha — 2026-12-26
- Forgot your password? Create a recovery code under Account and keep it somewhere safe. It sets a new password once and signs out all devices. No email is needed.
- Databases from earlier versions upgrade automatically.

## 0.28.0-alpha — 2026-12-26
- Try again: get a new answer to your newest question, also with another model or skill.
- Edit question: change your newest message. The old question and answer stay if the new try fails or is stopped.

## 0.27.0-alpha — 2026-12-26
- Search all your chats by words or parts of words, in any script, with a preview of the place found. Chats beyond the 200 newest can be opened again this way.
- Rename a chat.
- Fixed: after signing out, the hidden page still held the last account's chat list and messages until it was reloaded.

## 0.26.0-alpha — 2026-12-26
- Answers are laid out: headings, numbered and nested lists, tables, quotes and code with its own copy button, on phones and in right-to-left languages too.
- Links in answers show their real website next to the text. Pictures in answers are never loaded, because loading one would tell another server what is in the chat.

## 0.25.0-alpha — 2026-12-25
- Ask me first: write one line, and the AI asks up to three questions with replies to pick from. Your answers become a visible part of the message, so a good result no longer needs a well-written prompt.
- New skills need only your own words. "Fill in the rest for me" suggests the name and when to use the skill, and your instructions stay exactly as you wrote them.
- Skills are also chosen when a message is only the material for them, such as a recipe to convert.
- Change your password under Account. All other devices are signed out.
- `docs/METHODS.md` lists known methods for good AI use with their sources, and what the app does with each. `docs/EXPERIMENTS.md` records what was tried, including failures.

## 0.24.0-alpha — 2026-12-24
- Memory: notes that every chat can use, such as "I am left-handed" or "always answer in bullet points". You can see, change, delete and export all of them, or switch memory off.
- After an answer, the AI can point at a sentence you wrote and offer to remember it. Nothing is saved until you agree, and it never writes a note in its own words.
- Databases from 0.16 to 0.23 upgrade automatically.

## 0.23.0-alpha — 2026-12-24
- Word files (.docx): text, headings, clause numbers, tables and footnotes. Deleted and hidden text is left out.
- Scanned PDF pages, PNG and JPEG files are read on this computer (OCR), in the background. Finished pages can be used at once, and reading continues after a restart. Sources say when text came from a picture.
- Pages that cannot be read reliably are left out and counted instead of giving wrong answers.
- English and Japanese are included; other languages can be added with one free package each.
- Arabic and Hindi PDFs without letter information can now be read with their language package.
- `npm install` adds about 125 MB for OCR. `npm install --omit=optional` leaves it out.
- Databases from 0.16 to 0.22 upgrade automatically.

## 0.22.0-alpha — 2026-12-23
- Long chats no longer forget what you said. When a chat gets too long for the model, it still receives your own messages word for word, the newest turns, and the older answers that match your question. Only the other older answers are left out, and the chat says so.
- The stored chat stays complete. No model rewrites it, so nothing is changed by a summary.
- In long chats the beginning of the input stays the same for several turns, so the model has less to read again.
- Databases from 0.16 to 0.21 upgrade automatically.

## 0.21.0-alpha — 2026-12-22
- Search by meaning: questions in other words or another language find the right passage. Uses the optional free model EmbeddingGemma on the same computer; without it, search works as before.
- Passages that share words with a question but are about something else are no longer used.
- Files are prepared in the background and wait while a chat is being answered. The Files window shows the progress.
- Models that cannot chat are no longer listed for chat.
- Databases from 0.16 to 0.20 upgrade automatically, and existing files are prepared too.

## 0.20.0-alpha — 2026-12-22
- Reports now quote the matching sentence from your file when the AI's own wording cannot be confirmed, so sections are rarely empty.
- Reports work with reasoning models such as Qwen 3.5. Before, every sentence was rejected.
- Numbers written as 50.000, 1.500,50 or 5万 are recognised as the same number.
- Chats with local reasoning models answer directly instead of spending the whole answer on reasoning.
- Times such as 18:00 and 6 p.m. are recognised as the same figure.
- Added skills: six built in, plus your own. Only the skill in use is sent to the model. `SKILL.md` import and download.
- The recommended model is now Qwen 3.5 4B, chosen by measurement, and it is preselected when installed.
- Added the base for cloud models that only paying customers can use: signed Stripe events, prepaid credit with profit set aside first, and an operator command. Off by default, never used with real money.
- Databases from 0.16 to 0.19 upgrade automatically.

## 0.19.0-alpha — 2026-12-22
- Added PDF files. Answers and reports cite the page.
- Wrapped lines, columns, simple tables, headings and right-to-left lines are put back in reading order.
- Scanned, locked and damaged PDFs are refused with the reason, and pages that could not be read are counted.
- `npm install` is now needed for PDF support.

## 0.18.0-alpha — 2026-12-22
- Added reports from your files, with a source for every sentence and a list of the sentences that could not be confirmed.
- Added a Japanese interface. English stays the default for other browsers.
- File search now also handles Korean and Thai, and text that mixes scripts.
- Right-to-left text is displayed in the right direction.
- Databases from 0.16 and 0.17 upgrade automatically.

## 0.17.0-alpha — 2026-12-22
- Added file search: answers can use your text files and link to the passages they were given.
- Added account deletion. Export now includes files.
- `server/` is now the main application. The CI job that waited for the V14 import now tests and starts the real app.
- Fixed Stop sometimes leaving the model running and losing the partial answer.
- Databases from 0.16 upgrade automatically.

## 0.16.0-alpha — 2026-12-22
- Added a runnable local AI chat app in `server/`.
- Added a durable, atomic quota and prepaid ledger.
- Fixed the failing usage meter test: it expected the original event to vanish after a conflicting replay was rejected. The meter was correct.
- Ignored `data/`, so SQLite `-wal` and `-shm` files cannot be committed.
