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

## 0.68.0 (2026-12-28): what the planner and the writer of a report get to see
Of a file without headings the planner saw only the first line. For a lease it planned "Maintenance", "Subletting" and "Termination", and the ban on dogs was missing.

| Tuning files, 40 facts | Qwen: facts, empty headings, sentences, time | Llama |
| --- | --- | --- |
| First line only | 38, 3, 51, 100 s | 37, 5, 53, 100 s |
| All lines for the plan, whole file for the writer | 39, 0, 72, 140 s | 32, 6, 28, 68 s |
| **All lines for the plan, planned lines for the writer** | **38, 0, 32, 101 s** | **36, 2, 33, 53 s** |

- With good headings but the whole file, the writer filled one-fact sections: "This information is based on the document." With narrow questions Llama left out the rest of the line.
- Three local models put 87 of 93 lines under a fitting heading. So planning is not the weak part.
- Own mistake: the patterns first did not know that Qwen writes "3 月 31 日" with spaces, and a gain of 21 to 23 facts was reported that did not exist. Try patterns on every model's way of writing.
- Lines that may be half a sentence (text broken by lines, as from a PDF) are not used alone.

## 0.67.0 (2026-12-28): what was asked for but is not in the files
The model takes the listed things out of the request, then answers for each of them: "Does the text contain any information about X, even if it only says that there is none?" Missing if the likelihood of yes is under 0.1. Saying "missing" about something that is there is the worst mistake, so each case where it happened was cut off:

| Tried on | Things there that were called missing |
| --- | --- |
| One short file in the language of the request (11 requests) | none in three models |
| 4 requests about all 9 text files, only searched passages | 7 of 11 things called missing were there |
| The same with all files in full | 1 (Qwen), 3 (Gemma), 1 (Llama), all asked in German about English files |
| Files in another language, with the hint "the word may be written in another language" | Gemma: 13 of 28 in 7 requests, even "Preise" for "prices" |

- A search shows what fits best, not that nothing else is there. So the app says nothing if the files do not fit.
- The hint about languages looked right on the 4 requests with several files (Gemma 3 wrong to 0) and failed on 7 new ones. Few examples again.
- The language is compared by the program, not by the model: asked for the language of a file, the models were often wrong, and the app then said nothing.
- Questions without "even if it only says that there is none" failed on "there is no bus": the thing is dealt with, but the models said no.
- A comma also stands between halves of a sentence. Two things count as a list only with a word such as "and" between them, three also without.
- Not solved: Llama takes "briefly, simply" for things, and often returns no list at all.

## 0.66.0 (2026-12-28): "there is no information about ..."
In 36 saved reports, 8 of 336 sentences were remarks about the file instead of facts. A pattern finds the 5 that speak of missing information and none of the others in 367 saved sentences.
- Not found on purpose: "The house rules contain no offences", "there are no specific general rules". They look like sentences a file could hold.
- The pattern does not apply if the file uses the word itself ("we give no information by phone").
- Such a remark could help the reader, but models are bad at it: 2 of 3 in the new reports were wrong. The app should find out itself what is missing.

## 0.65.0 (2026-12-28): reports that say the same in other words
A Qwen report about a lease with five facts had 13 sentences; 8 of them said an earlier one again. The rule of 0.35.1 wants every word to be there, so "must be paid by" was enough to keep a sentence. Now only the words that stand in the files count. 161 sentences of 18 reports (set "tuning") and 14 cases written by hand, 10 of them no repetition:

| An earlier sentence has the words | Found in the reports | Wrongly left out by hand-written cases |
| --- | --- | --- |
| All earlier sentences together | 42 | 3 of 10 |
| Those together that share half of its words | 33 | 0 of 10 |
| **One of them alone** | **30** | **0 of 10** |

- Together is dangerous: after "the pool closes at 20:00" and "the gym has 8 lockers", the sentence "the gym closes at 20:00" looked like a repetition.
- The words of headings and file names have to count too, or the second of two shops with the same hours disappears.
- The rule compares sentences that are already saved, so a new idea takes seconds to try. Writing the 36 reports took an hour.
- If the report is in another language than the file, the words cannot be compared and repetitions stay.
- Seen on the way, see 0.66: remarks such as "there is no information about discounts" are confirmed by the check and stay in the report.

## 0.63.0 (2026-12-28): deadlines in files
"Payable within 21 days of the invoice date", with the invoice date in the same passage. 26 questions about dates, used for choosing (`SET=tuning` and `final`), one run:

| Behind a period stands | Qwen 3.5 4B | Gemma 3 4B | Llama 3.2 3B |
| --- | --- | --- | --- |
| Nothing (0.62) | 20 | 17 | 15 |
| The end, for every period and from every date | not measured | 7 of 12 (from 7) | 16 |
| **The end, only if a word gives the direction; days that are over are left out** | **25** | **21** | **22** |

- The second way put "3 months after the end" behind "a notice period of 3 months", and gave two days where one was over. Models then used the wrong one, also for questions they had right before. A fact that is true but beside the point does harm.
- The note stands at the end of the clause. In the middle of it ("30 days (...) before the end") the sentence falls apart.
- With "arrival 12 February, departure 19 February" and "21 days before arrival", Gemma and Llama counted from the departure. The word in front of a date now decides.
- "Is Jonas still in his trial period?" stays hard for Gemma and Llama, although the last day is given.
- Grading: an answer that begins with "Yes" and ends with "expired" is wrong, and Qwen writes "2027 年 3 月 14 日" with spaces.

## 0.62.0 (2026-12-28): dates that stand in files
"How many days until my lease ends?", with the date in a file (`server/e2e/file-dates.mjs`). Tuning set, 12 questions about dates, one run.

| Way | Qwen 3.5 4B | Llama 3.2 3B |
| --- | --- | --- |
| Only today's date (until 0.61) | 6 | 5 |
| **Weekday and distance in brackets behind each date** | **8** | **7** |
| The same and "the brackets are exact, use them" | not finished | 5 |

- First try: a list of facts below the question, as for dates in the question (0.42), with "3 months after ..., 3 months before ...". Graded with a fixed answer line: Qwen went from 10 to 8, Llama from 2 to 0 and from 5 to 3 of 6 on other questions. With several dates and periods the models take a fact of another date. A fact has to stand beside what it is about.
- "End with a line Answer: ..., dates as YYYY-MM-DD" spoiled the test: models gave the date where days or a weekday were asked, or left the line out. The numbers in the table are without that line. Ask as users do.
- A pattern for a date has to refuse another year, and "not active yet, it starts ..." must not count as right because of "starts". Both were found only by reading the answers.

## 0.61.0 (2026-12-28): Llama refuses right sentences of a report (not solved)
Tuning claims (`server/e2e/claims.mjs`), 36 right ones and the 33 wrong ones whose figures are in the source, one run. The final claims were run too, but not looked at, because nothing was changed.

| Llama 3.2 3B | Right ones kept | Wrong ones accepted |
| --- | --- | --- |
| "Does the text support the statement?", yes from 0.5 (now) | 24 | 2 |
| The same, yes from 0.2 | 31 | 5 |
| "Does the statement say anything that the text does not say?" | 6 | 23 |
| "Is there a mistake in the statement?" | 5 | 12 |
| "According to the text, is the statement true?" | 25 | 3 |
| The statement before the text | 9 | 0 |

- Llama puts right above wrong sentences well enough (it ranks 94% of the pairs correctly), but is careful in general. A lower limit trades quotes for mistakes, and a mistake is worse. Kept as it was.
- Small models do not understand the question the other way round. Averages of two or three questions were not better either, for Llama and for Gemma.
- Gemma is certain (1.0) of its 8 wrong yeses, so no limit helps there. Qwen 3.5 4B accepts 2 and keeps all 36; it stays the recommended model.
- Saved answers to the hard questions of 0.41, counted: 4 of 33 of Qwen reached 1,024 tokens. The app calls them incomplete and offers "Write the rest" since 0.44, so nothing was missing.

## 0.60.0 (2026-12-28): wrong weekdays and results in reports
Does the model that checks a report notice them? 10 wrong and 10 right sentences in five languages, one run each (`server/e2e/report-mistakes.mjs`). "Alone" is the source only, "in a text" the same between other paragraphs of a short file (LONG=1):

| Model | Wrong ones refused, alone | in a text | Right ones kept, alone | in a text |
| --- | --- | --- | --- | --- |
| Qwen 3.5 4B | 10 of 10 | 10 of 10 | 8 of 10 | 7 of 10 |
| Gemma 3 4B | 9 of 10 | 7 of 10 | 10 of 10 | 8 of 10 |
| Llama 3.2 3B | 10 of 10 | not run | 1 of 10 | not run |
| **With the program** | 10 of 10 for all | 10 of 10 for both | as above | as above |

- The models were better at this than expected. The program mainly helps Gemma, and it saves a call to the model. It also makes the note "a mistake in your file" true, because what the model gets wrong no longer reaches the report.
- Dates without a year are not compared with the calendar in reports: files can be years old. They are only compared with the file.
- Over 984 texts from saved real reports and 3,062 from the test files the notes appeared twice, both times rightly.
- Llama refuses nearly every right sentence that contains a date or a sum; the report then quotes the file. That is safe but reads badly (open).

## 0.59.0 (2026-12-28): asking a cloud model for the rest
Not every provider accepts an unfinished answer as the last message, so a cloud model is asked to write the unfinished line once more (the way of 0.58). No cloud model was called. Local models stood in its place, 12 questions, one run each, joins read by hand:

| Model | Goes on at the right place |
| --- | --- |
| Qwen 3.5 4B | 12 of 12 |
| Llama 3.2 3B | 8 of 12 |

- The program that joins the parts was improved with these same answers, and the 7 that had not joined well were run again with 600 instead of 130 tokens, so the numbers are flattering. With 130 tokens Qwen had 9 of 12: it writes a table again from its head, and only a longer reply reaches the unfinished row.
- Llama's failures: it reworded the line or began the whole document again. In two that joined, it later started over. In the app Llama is not asked this way; it goes on from its own text.
- A real cloud model has to be measured before launch.

## 0.58.0 (2026-12-27): the rest of an answer with Gemma 3
Gemma 3 4B in Ollama closes its unfinished message and opens a new one. The four cut answers of 0.44.0, joins read by hand (`server/e2e/continue.mjs`):

| Way | Goes on at the right place | Kept? |
| --- | --- | --- |
| The unfinished answer is the last message (as for other models) | 1 of 4; once "I cannot provide a translation" | No |
| "Continue exactly where it stopped" | 2 of 4 | No |
| The same with the last 80 characters | 2 of 4 | No |
| "Begin with these last words of it" | 1 of 4 | No |
| **"Write this line again in full, then the rest"; the program cuts off the repeated part** | **4 of 4** | **Yes** |

- As the app does it, with eight new questions: 10 of 12 went on well. One wrote a paragraph of a letter a second time (open). One was refused because the cut line was only "4. **"; after a change for such lines it goes on as well.
- Asking a small model to repeat something and removing it by program is more reliable than asking it not to repeat anything.

## 0.57.0 (2026-12-27): telling a model about its wrong weekdays
16 real answers with wrong weekdays, followed by "make it shorter" or "write it as a message" (`server/e2e/weekday-corrections.mjs`). Answers that again had a wrong weekday, one run each:

| | Not told | Told ("Correction: ... this date is a Monday") |
| --- | --- | --- |
| Llama 3.2 3B | 16 of 16 | 10 of 16 |
| Qwen 3.5 4B | 14 of 16 | 10 of 16 |

- Read by the developer: of Qwen's 6 told answers without a finding, one still named a wrong day that the check cannot see ("Wednesday, January 21" without a year fits 2026). Told or not, about 6 in 10 are still wrong.
- Of the 6 better ones of Llama, 5 had the right days and one simply left them out. In one, being told made it write more wrong days than before. So the note below the answer stays necessary.
- The first version of the check called right answers wrong: it joined a date with the weekday at the start of the next line. Running it over all saved answers showed that at once; the made-up examples had not.

## 0.49.0 (2026-12-27): right weekdays in plans and invitations

The model gets the days of the weeks a request is about. A program counted answers with at least one wrong pair of weekday and date, 12 requests each, one run:

| Way | Tuning, Qwen 3.5 4B / Llama 3.2 3B | Second set, Qwen / Llama | Kept? |
| --- | --- | --- | --- |
| Only facts about named dates (0.48) | 4 / 4 | 5 / 2 | |
| All weeks up to the date, in English | 2 / 3 | not run | No: Japanese answers mixed up day and month ("28月28日") |
| The same in the language of the request | 1 / 1 | 1 / 4 | No: Llama started from the first row or copied all of them |
| Only the week of the date and the one before; "write only the days needed" | 1 / 1 | 1 / 1 | No: Qwen then wrote bare lists of dates without the plan |
| The same; "still write everything the message asks for" | not finished | 0 / 4 | **Yes** |

- On a **third, new set** (read by a person, right answers): Qwen 3 before, 10 after; Llama 4 before, 9 after. The program misses answers without weekdays and once counted right ones as wrong, so the final set was read.
- The list made plain questions worse: of 17 older questions such as "How many days until 9 April?" Qwen missed 3 that it had right before; twice it went on explaining until the answer was cut off. Such questions now get the facts only, and all 40 older questions the same text as in 0.48.

## 0.40.0 (2026-12-26): letting the program calculate
The model fills in calculation, column, conditions and groups; the program does the arithmetic. 16 tuning questions about one table, one run each, right / no result / wrong:

| Way | Qwen 3.5 4B | Llama 3.2 3B | Kept? |
| --- | --- | --- | --- |
| First version, comparisons in words ("at least") | 13 / 0 / 3 | 7 / 2 / 7 | |
| The model first writes what the question asks; a hint when to use "at least" | 12 / 1 / 3 | 6 / 8 / 2: it then used "at least" everywhere | No |
| Signs (`>=`), and the program repairs or refuses picks that make no sense | **15 / 0 / 1** | 9 / 2 / 5 | **Yes** |
| The same, with the kind of calculation decided last | 12 / 0 / 4 | 10 / 2 / 4 | No |

- Naming one choice in the instructions makes a small model use it everywhere.
- Checks in the program helped more than words in the prompt: one row is not a sum, one group alone is not a comparison, words have no order, no match means no result.
- Gemma 3 4B never filled in a condition and counted all rows. Llama likes "sum". A wrong exact-looking number is worse than none, so only Qwen may pick.
- With a text field, Qwen twice wrote `}` instead of a number. Allowing numbers as well solved both cases.
- The two last-check tables have now been read and are tuning tables from here on.

## 0.48.0 (2026-12-27): right totals while the model writes

Same questions as in 0.47.0, one run each. "Right" means that the right result stands in the answer.

| Way, 12 tuning questions | Qwen 3.5 4B | Llama 3.2 3B | Gemma 3 4B | Kept? |
| --- | --- | --- | --- | --- |
| Model alone (0.47.0) | 9 | 5 | 4 | |
| Told to write each calculation as 1 + 2 = 3 | 10 | 7 | 8 | No |
| Stopped at every "=", the program writes the result | 11 | 10 | 9 | No |
| Both | 10 | 7 | 10 | No |
| **Stopped only when the number it writes is wrong** | **12** | **12** | not used | **Yes** |

**12 new questions**, written before the last version existed and not read until it was finished:

| | Qwen 3.5 4B | Llama 3.2 3B |
| --- | --- | --- |
| Model alone | 7 right, 182 s | 2 right, 155 s |
| With the program | **10 right**, 196 s | **7 right**, 126 s |

- All 7 answers that stayed wrong set up the calculation wrongly or show none. No written result was wrong.
- Being told how to write made Llama number its steps and add the numbers of the list ("1 + 286.50").
- **Writing the result at every "=" would have been a mistake**: it fills in "5 + 3 = ___" on a worksheet for children. It also interrupts models that are right.
- **Gemma 3 in Ollama does not go on from its own text**: its template closes the message and opens a new one. It lost line breaks and once multiplied by 47 without end. Now the app asks each model once to go on from "One, two, th": Qwen and Llama say "ree", Gemma 3 and SmolLM2 start again.
- Single runs on 12 questions: a difference of one or two can be chance, five hardly.

## 0.47.0 (2026-12-27): wrong totals in a chat

Found by using the app on a phone: Qwen 3.5 4B set up 50,000 + 53,000 + 52,000 + 70,000 + 45,000 correctly, wrote 340,000 (right: 270,000), and "corrected" itself to 342,000 when thanked.
`server/e2e/arithmetic.mjs` asks 24 everyday questions without a file (bills, wages, discounts, averages; five languages; written by the developers). One run each. No prompt was changed: ordinary code (`server/web/arithmetic.js`) works out every "a + b = c" in the answer again.

| | Qwen 3.5 4B | Llama 3.2 3B | Gemma 3 4B |
| --- | --- | --- | --- |
| Wrong answers, tuning | 3 of 12 | 7 of 12 | 8 of 12 |
| of these corrected, first version | 1 | 4 | 1 |
| of these corrected, final version | 3 | 7 | 5 |
| **Wrong answers, new questions** | **1 of 12** | **5 of 12** | **4 of 12** |
| **of these corrected** | **0** | **3** | **3** |

- No correction was itself wrong in these 72 answers. Two stand below an answer whose end result was right or a cent off; the calculation in it was wrong. Of 379 lines with a calculation in our older results, 4 were marked, all rightly.
- **One "correction" was wrong while this was built**: "1.480 euros * 0.21 = 310.80" uses the point for thousands and for decimals. So every calculation is read in three ways, and it is marked only if it is wrong in all of them. Mixed units, 200 + 10%, unknowns, powers and remainders are left alone.
- What is missed: a total without its calculation, and a wrong way (a tax on the discount instead of the price).
- With the correction in the chat, the next answer used the right total 4 times out of 4 (Qwen and Llama, two questions each), without it 0 of 4.

## 0.46.0 (2026-12-27): sections about something else

With nine files in the account, the plan for a narrow request is filled up with whatever else the files hold: a report on an error of the coffee machine had sections on travel insurance, passwords and the lease. Of 63 written sections in 16 new reports, 29 fitted, 28 were about something else and 6 could be seen either way (left out below).
Each section was labelled by the developers before the judgements of the model were seen. Every section is judged alone, one question each. One run.

Tuning (24 earlier reports, each with two foreign sections added; 46 fit, 54 do not). "Moved" is what the rule would take out of the report.

| Question, rule | Llama 3.2 3B: fits, but moved | rightly moved | Qwen 3.5 4B: fits, but moved | rightly moved |
| --- | --- | --- | --- | --- |
| "Is there anything in the notes that belongs in the answer?", yes below 0.5 | 8 of 26 | 20 of 28 | 2 of 20 | 24 of 26 |
| "Does this section belong in a report that answers the request?", yes below 0.5 | 26 of 26 | 28 of 28 | 4 of 20 | 25 of 26 |
| "Is the text about what they asked for?", yes below 0.5 | 26 of 26 | 28 of 28 | 10 of 20 | 26 of 26 |
| "Is the text about something else than the request?", no below 0.5 | 6 of 26 | 6 of 28 | 3 of 20 | 24 of 26 |
| "Does this section belong", below a tenth of the best section | 0 of 26 | 13 of 28 | 2 of 20 | 24 of 26 |
| **The same, below a twentieth** | **0 of 26** | 7 of 28 | **1 of 20** | 22 of 26 |
| **New requests, a twentieth (fixed before)** | **0 of 12** | **8 of 16** | **0 of 17** | **8 of 12** |

- **Compare within the report, not with a fixed limit.** Llama says "no" to every section, fitting or not, but it is far surer about the wrong ones. The same rule then serves both models.
- The threshold is careful on purpose, and a moved section stays readable, because some requests name several things ("working hours, leave and the coffee machine"), and there a fitting section can look far worse than the best.
- Taking such sections out before the report is judged as a whole: on 32 reports that fit, 5 needless warnings instead of 6; on 12 that do not, 11 caught both ways.
- Cost: one short question for each section, 0.5 to 1 second each here.

## 0.45.1 (2026-12-27): the warning that files may not cover the request
First, single questions about a request and its material (`server/e2e/report-warning.mjs`, written by the developers). "Fits" should give no warning; another subject, or the same field without the facts asked for, should. One run each; "yes" counts from a likelihood of 0.5 unless marked.

| Question to the model | Llama 3.2 3B: warned though it fits | caught | Qwen 3.5 4B: warned though it fits | caught |
| --- | --- | --- | --- | --- |
| Tuning: "contain information that the request asks for?" (before) | 11 of 20 | 10 of 10 | 5 of 20 | 10 of 10 |
| "answer at least a part of the request?" | 14 of 20 | 10 of 10 | 4 of 20 | 10 of 10 |
| The same, warning only below 0.07 | 7 of 20 | 10 of 10 | 0 of 20 | 9 of 10 |
| The same, request before the material | 12 of 20 | 9 of 10 | 1 of 20 | 10 of 10 |
| "help with the request, at least a little?" | 5 of 20 | 8 of 10 | 2 of 20 | 10 of 10 |
| **"Is there anything in the notes that belongs in the answer?"** | **4 of 20** | 9 of 10 | **0 of 20** | 9 of 10 |
| Final sets, before | 26 of 30 | 18 of 18 | 9 of 30 | 18 of 18 |
| Final sets, the best question | 13 of 30 | 18 of 18 | 0 of 30 | 17 of 18 |

**Then whole reports, and the best question failed there**: three of four reports about something the files do not cover got no warning. It was asked for every section, and one "yes" was enough, so a wrong report had up to five chances to pass.
Now the finished report is judged once, by the mean of two questions: the best one above, and "Does the report answer the request, at least in part?"

| Whole reports, the way kept | Llama: warned though it fits | caught | Qwen: warned though it fits | caught |
| --- | --- | --- | --- | --- |
| Reports used to choose it | 3 of 7 | 3 of 3 | 0 of 7 | 3 of 3 |
| **New requests and other files** | **1 of 5** | **2 of 3** | **0 of 5** | **3 of 3** |

- Measure the whole way the app goes, not only its best part. The good numbers for pairs did not show how several answers are put together.
- The numbers are small, and the old way was not run on the new requests. On the four requests of the final set of 0.45.0 the old way warned wrongly in 4 (Llama) and 1 (Qwen), the new one in 3 and 0.
- 26 of the 48 final pairs had been used once before, to check the limit of 0.07.
- One report failed because Qwen gave no usable plan twice. 23 tries with the same request, in other orders of the files, all worked. The second try used to repeat the first at temperature 0; now it uses 0.7. Whether that helps is not measured.

## 0.45.0 (2026-12-27): reports about "this year" or "last month"
`server/e2e/report-dates.mjs`, requests and files written by the developers, today set to 27 December 2026, one run each. Counted by finding words of each fact in the report.

| Set and way | Qwen 3.5 4B: facts wanted | from another time | Llama 3.2 3B: facts wanted | from another time |
| --- | --- | --- | --- | --- |
| Tuning, 2 requests, before | 6 of 6 | 3 of 7 | 4 of 6 | 2 of 7 |
| The model is told today's date | 6 of 6 | **5 of 7** | 6 of 6 | 3 of 7 |
| **The program takes out sentences about other times** | 6 of 6 | **0 of 7** | 6 of 6 | **0 of 7** |
| Final, 3 requests that name a time, before | 5 of 6 | 6 of 9 | 4 of 6 | 9 of 9 |
| **Final, the program** | 6 of 6 | **0 of 9** | 6 of 6 | **0 of 9** |

- Telling a small model the date is not enough, not even with the years as headings. What it must not use, it must not see.
- The final set was new to the models, but not to the program: a German date that broke a sentence was found there while building.
- A fourth final request, "Which invoices are overdue?", names no time, so nothing is taken out. Both models then listed all four invoices, Qwen saying correctly which two are not overdue. The check left out their correct "is overdue" too, because it does not know the date. Open.
- The warning that files may not cover the request came wrongly in 6 of 12 reports with the program and 11 of 12 before.

## 0.44.0 (2026-12-27): going on with an answer that was cut off
Four answers (English, Japanese, code, a German table) were cut after 130 to 170 tokens and continued, joins read by hand (`server/e2e/continue.mjs`):

| Way | Llama 3.2 3B, goes on at the right place | Qwen 3.5 4B | Kept? |
| --- | --- | --- | --- |
| **The unfinished answer is the last message of the chat** | 4 of 4 | 4 of 4 | **Yes** |
| "Your last message was cut off. Continue exactly where it stopped. Do not repeat anything." | 0 of 4 | 0 of 4 | No |
| The same, with the last 80 characters shown | 1 of 4 | 0 of 3 (one not run) | No |

- Asked to continue, both models began the sentence, the function or the whole table again. Left alone with their own unfinished text, they just wrote on.
- It depends on the model server accepting an answer as the last message. Ollama does; other servers and cloud providers were not tried.

## 0.42.2 (2026-12-27): when the user asks for a language
"Translate into Japanese: …" often came back in English. The app's instruction "Answer … in the language the user writes in" was suspected (`SET=wishes server/e2e/languages.mjs`). Llama 3.2 3B, tuning set, two runs, counted after reading:

| Instruction | Translate or write in a language | A language is only mentioned | Kept? |
| --- | --- | --- | --- |
| "in the language the user writes in" (before) | 9 of 22 | 6 of 6 | |
| Nothing about languages | 7 of 22 | 6 of 6 | No |
| "in the language the user writes in, or in the language the user asks for" | 14 of 22 | 6 of 6 | No |
| **"If the user asks for a language or a translation, write in that language; otherwise write in the language of the question."** | **18 of 22** | 6 of 6 | **Yes** |

- The suspicion was wrong: without the sentence it was no better. A small model has to be told that it may leave the language of the question, and the case that matters has to come first.
- The program that recognises languages called short German and Spanish answers wrong; the counts are after reading. It now knows "um" as a German word.

## 0.42.1 (2026-12-26): the language of the answer
After two turns in one language, the user asks in another (`server/e2e/languages.mjs`). Llama 3.2 3B, tuning set, two runs:

| Way | Changed in the chat | File in another language | Asked for a language | Nothing changes | Kept? |
| --- | --- | --- | --- | --- | --- |
| System prompt says "in the language the user writes in" (before) | 5 of 12 | 8 of 8 | 5 of 8 | 6 of 6 | |
| Also "(Answer in the language of this question, unless it asks for another one.)" | 7 of 12 | 8 of 8 | 4 of 8 | 6 of 6 | No |
| Also in the system prompt "The newest message decides the language …" | 8 of 12 | 8 of 8 | 4 of 8 | 6 of 6 | No |
| **The program recognises the language: "(Answer in English.)"** | **12 of 12** | 8 of 8 | 3 of 8 | 6 of 6 | **Yes** |

- A rule about languages in general is weak, the name of the language is strong. The same was found for reports.
- "Asked for a language" had the same prompt in the first and the last row, so 5 against 3 is chance. It is low in both, and a task of its own.
- The first grader took short Spanish and long German answers for wrong; the counts above are after reading them.

## 0.42.0 (2026-12-26): questions about dates
The model did not know the date, and miscounted days. Now it is told the date, and the program adds the exact days for dates, amounts and weekdays in the question (`server/e2e/date-questions.mjs`; three sets of questions with a known answer).

Where to put the facts, Llama 3.2 3B, two runs of 28 questions. Facts and today's date were given in every row:

| Way | About dates | Other questions |
| --- | --- | --- |
| Above the question, "use it if it helps, do not count yourself" | 23 of 40 | 12 of 16 |
| The same with "and do not mention it" | 24 of 40 | 11 of 16 |
| Above, as "facts about the days in my question" without tags | 13 of 40 | 7 of 16 |
| **Below the question, "if the answer is in it, copy it"** | **33 of 40** | 9 of 16 |

- Several of the other questions had no facts to add, so their prompt was the same in every row: from 7 to 12 of 16 is partly chance. Two of the misses were real: with days only, Llama said that someone born 6 years earlier was "96" older. Years and months are now worked out as well.
- Qwen was measured with the first two ways and with the last one, not with the third.
- Being asked for "a date as YYYY-MM-DD", models wrote numbers and weekdays as dates too. That was the test's fault and the wording was changed.
- The result on new questions is in `TEST_REPORT.md`. All three sets have been read and are tuning sets from here on.

## 0.39.0 to 0.41.1 (2026-12-26): hard questions, "work step by step"
16 questions that need several steps (`server/e2e/hard-questions.mjs`), Qwen 3.5 4B, two runs each.

| Way | Right | Middle time for the whole answer | Kept? |
| --- | --- | --- | --- |
| As the app asks now | 19 of 32 | 39 s | **Yes** |
| Told to work step by step and to check once | 24 of 32 | 78 s | No |

- Three misses of the first way came from the test itself: it asks for dates and times in a fixed form, and the model then gave a date to a question about a name, and "02" for 2. Without them it is 22 against 24, which can be chance, for twice the wait.
- The model already works step by step when a question needs it. Being told so made some answers so long that they were cut off.
- **Corrected in 0.42.0:** this said that 8 of the 13 misses were sums, dates and days of the week, which a program would get right. Reading the answers showed that the single sums were nearly all right. What went wrong was the plan (9 months instead of 6, a cheaper combination not considered) and counting days. A calculator would help little; exact dates do, see 0.42.0.
- The model's own reasoning was stopped after two questions: both right, but about 5 minutes each, and both had used up 1,500 tokens of reasoning. Too slow for this machine. Other models were not measured.

## 0.36.0 (2026-12-26): follow-up questions about files
"And how do I fix that?" was searched by its own words only. Tuning set: 12 that continue, 6 about something else.

| Way | Qwen, continue | Llama, continue | Llama, something else | Kept? |
| --- | --- | --- | --- | --- |
| Search the new message only (before) | 3 of 12 | 1 of 12 | 6 of 6 | |
| Always add the earlier passages, and tell the model to ignore them if they do not fit | 8 | 6 | **3 of 6**: it refused general questions because the files do not cover them | No |
| Search with both questions joined, if the new one is close to the earlier passage | 9 | 7 | 6 | No, slower to begin and no better |
| Only the earlier passage, if the new message is close to it | 9 | **10** | 6 | No, see below |
| The earlier passage first, then the usual results | 9 | 7 | 6 | **Yes** |
| The same with two passages in all | 9 | 7 | 6 | No, no better |

- **The best score was not taken.** "Only the earlier passage" won on the questions written for it. A count over all pairs of our older questions, without any chat model, showed that likeness cannot tell a follow-up from a short complete question ("Who do I call about a dripping pipe?"): 88 of 937 pairs would have lost the passage that answers them. Adding instead of replacing loses none.
- Small models do not ignore passages when told to. What should not be used must not be sent.
- Counting over saved questions took seconds and changed the decision. Do that before a slow measurement with chat models.

## 0.35.1 (2026-12-26): reports that repeat themselves
Seen in a screenshot of a report by Llama 3.2 3B: the same fact in four sections. No prompt was changed; ordinary code compares the sentences.
- **First idea, "most words are the same", was not used**: "closed on Monday" and "closed on Tuesday" share most of their words. All words have to be there.
- **Figures**: "20 days of leave" was wrongly taken as said by "25 days after ten years, all others 20 days". An earlier sentence with a second figure no longer counts, unless the later one has no figure.
- **"Not"** is compared by parts of a sentence, because one sentence often says one thing and denies another.
- Checked by reading five real reports by Llama: 3 of the 3 short ones had one repetition left out, and nothing was wrongly left out of the 17 sentences of the two long ones.

## 0.35.0 (2026-12-26): are the built-in skills worth it?
15 tasks, each asked twice with and without the skill; ordinary code checks the answers (`server/e2e/skill-effect.mjs`). Points with Qwen 3.5 4B:

| Skill | Without | With | Decision |
| --- | --- | --- | --- |
| Translate | 26 of 26 | 26 | Kept, but the tasks were too easy to show anything |
| Summarize | 22 of 24 | 23 | Kept, same remark |
| Explain simply | 12 of 18 | 18 | Kept |
| Meeting notes | 15 of 26 | 24 | Kept; a longer version also had 24 and was slower, so not taken |
| Email reply | 30 of 38 | old version 27, new version 34 | Rewritten |
| Code review | 20 of 24 | 19 to 21 in four versions | **Removed** |

- **Email, on new questions**: 33 of 38 with and without the new skill, so the gain on the first tasks was partly luck. It was taken because both sets together are 67 instead of 63 of 76, Llama has 31 instead of 29, and the answer comes sooner. The old version was not tried on the new questions.
- **Naming a thing brings it about**: "With none: begin with a subject line" put a subject line on all 8 replies. The wording before had it on 1 of 8.
- **"Try a hostile input as well"** made Qwen invent three bugs in a correct one-line function and write for over two minutes.
- **Code review**: Llama had 17 instead of 20. The answers often contain "wait, let me check that again": the model writes before it has thought, and no wording helps against that. On new questions Qwen had 20 instead of 18 of 20, which is within the noise.
- **Our own mistakes**: the pattern for "says the code is fine" matched the word "Corrected", so invented bugs counted as right. Reading the answers showed it.
- Some checks favour the skill because it asks for just that (a common misunderstanding, a table, headings). Without them the five skills still have 116 instead of 105 of 122 with Qwen and 106 instead of 96 with Llama.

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


## 0.89.0 (2026-12-29): sections about files that have nothing to do with the request
Idea: when passages were found for a request, show the plan of a report only the headings, or only the first line, of the short files without any. **Not decided, not adopted.** The comparison was stopped after one request, because Qwen 3.5 4B on this computer needed 94 seconds for the search and 95 for each plan, and it would have tuned the app for a small local model. That one plan had no such section. Look at it again with the first cloud model.

## 0.85.0 (2026-12-29): what a report about long files misses
Of long files the planner sees only headings, and of those without headings little more than the first line. How many of the facts a request needs get into the passages that the writer reads first? Qwen 3.5 4B in place of the cloud model, 2,000 tokens for the outline, one run each. "Headings": 23 files, 121 passages. "Plain": two long files without headings and two short ones, 62 passages. The requests avoid the words of the files.

| Facts for the writer | Headings only | One search for the whole request first |
| --- | --- | --- |
| Tuning, 8 requests: headings / plain | 0 / 5 of 25 | **11 / 13** |
| Second set, 8 requests: headings / plain | 4 / 7 of 22 | 10 / 7 |
| **Third set, run once with the finished code, 8 requests: headings / plain** | 0 / 1 of 17 | **2 / 7** |

- Measured with `server/e2e/report-finding.mjs`.
- The second set was meant to be the last one. The version tried on it also gave the writer the found passages before those that share words with the heading: 8 / 3, no better than nothing. Going back to the old order gave the 10 / 7 above, calculated from the same plans. So a third set was written.
- The rule for adopting it was written down before the third set: clearly more in total, and at most one fact less in either kind of file. Still, three of four facts are missed: the small model often named only the first passage of all when it was not sure. Whether a cloud model does better was not measured.
- **A question worded for reports was worse** (6 instead of 10 of 25 facts named in the plain files): asked to "think of every part of the request", the model often named only the first passage of the list.
- More lines in the outline made the model list line numbers without end. The plan was cut off, and the whole report failed. Now at most 20 for a section, and room for 900 tokens.
- A paragraph on one very long line is spread over several passages. The first version took such lines from the file, not from the passage, and showed nothing of them. A unit test found that, not the measurement.
- With short files about other things next to long ones, the model plans sections about them, too ("Lease terms" in a report about taxes), in both versions. Not solved.
- Whole reports were tried for three requests of the third set with the new version: all were finished, with 48 sentences, but none of their 7 facts was in them. The old version was not run on them. So a gain is shown for what the writer gets to read, not yet for the finished report.
- Own mistake: three waiting commands were started at once instead of one after another, so the time looked longer than it was.

## 0.123.0 (2026-12-30): more files than a model can read
Measured without any AI: the 48 questions in other words than the file (24 for tuning, 24 final) in a collection of 5,866 passages. For only **13 of 48** the right passage was among those that the model could read, because it had to share a word with the question. For 4 there was nothing to read at all. With 12,357 passages the numbers are the same.

- Now the model writes search words first. In 0.82.0 words written by Qwen 3.5 4B found 13 of 24 passages by themselves, where the words of the question found 1. How many reach the model now is **not measured**: no model was at hand.
- Not chosen: reading groups of neighbouring passages first. Of 17,000 passages each group would be about 8 pages, shown with 20 words, and shortening 20 million characters would hold up the server.
- **The search had been made again for every passage**, because the inner query named a column of the outer one. 6.1 s with 5,866 passages, 45.7 s with 12,357; 4 ms with the first after the change. No test had more than 850 passages with a common word. A test now has 2,500 for each of two people.

## 0.82.0 (2026-12-28): search by meaning without an embedding model
On a server without a local model only words are compared. Can a cheap chat model close the gap? Qwen 3.5 4B took its place. 111 passages of 23 files, one run each. "Other words": the right passage is among those given to the answer. "Long files": 10 questions about our own documents of up to 39 passages, written for this.

| Tuning questions | Other words (24) | Long files (10) | Unrelated: the model names nothing (16) |
| --- | --- | --- | --- |
| Words only | 1 | 3 | (12 find nothing) |
| Model writes search words | 13 | not tried | 11 to 13 |
| Model names the file from its first lines | 21, all parts of the file | 2, the right file | 14 |
| Model reads all passages in full, answers with numbers | 19 | 6, with words 8 | not tried |
| The same with 30 words of each passage | 16 | 6, with words 8 | **4** |
| 30 words, answers with file name and number | 16 | 5 | **16** |
| **The same, with neighbours, six passages** | **20** | **7** | **16** |

Final questions, run once with the finished code: **16 of 24** (first: 10), words only 3 of 24. 6 of 16 unrelated questions found nothing, words only 6 as well: the ten wrong matches are the same, from the words.

- **How the answer has to look mattered as much as what the model reads.** Asked for numbers in one long list it was often off by one and named something for 12 of 16 unrelated questions. Asked for a file name with a number in that file, it said "none" to all 16.
- A third of the text was as good as all of it, at a third of the cost.
- The words are still searched: they find codes and names. All wrong matches for unrelated questions now come from them. Leaving them out where the model says "none" was not measured; it would lose at least one right answer of the long files.
- The final result is lower than the 20 of the tuning set, on which the format and the number of passages were chosen.
- For long files a weak model is still often in the wrong part. Whether a cloud model is better was not measured. EmbeddingGemma stays the first choice where it is installed: free, 30 ms a question, and 24 of 24.
- Own mistake: the first final run was started next to other tests on the same processor and ran into a time limit, before any question was answered.

## 0.81.0 (2026-12-28): the provider's cache
- Always asking for the cache makes slow chats up to 21% dearer (40 messages, calculated). Asking only after a quick reply gives up some of the gain and limits the loss to 11%.
- The first version looked right in every test and still lost money: for a model with room for 3,000 tokens the app shortens the chat every second message, and each time the cache was written for nothing (3% dearer over 40 messages, 5% over the last 20). Playing whole long chats against a stand-in that keeps a cache like the real one showed it. A test of single requests cannot.
- Own mistake: the stand-in first charged 150 tokens for answers of 500, which made the saving look like 74% instead of 66%.

## 0.80.0 (2026-12-28): what to remember, without a model
Could rules about words ("I am a ...", "I live in ...", "always answer ...") in seven languages find a sentence worth remembering, at no cost? Rules written on the tuning set, one run each:

| Messages | Facts found | Needless offers |
| --- | --- | --- |
| Final set, 24 | 8 of 10 | 0 of 14 |
| 40 new ones, written before the rules | 17 of 18 | 0 of 22 |
| 40 traps such as "I keep getting an error" | none in them | **21 of 40** |
| Stricter rules, final set | 7 of 10 | 0 of 14 |
| Stricter rules, 50 new and harder ones (set `hard`) | **11 of 23** | **9 of 27** |
| The same 50, Qwen 3.5 4B with the present question | **22 of 23** | 8 of 27 |

Not used. The lesson is in the second line: whoever writes both the rules and the messages gets a result that is too good. Only messages meant to break the rules showed it.

## 0.78.0 (2026-12-28): choosing a skill without a model
On a server without a local model a program could compare the words of the message with the names and descriptions of the skills, at no cost. Tried on the tuning messages (`test/fixtures/knowledge/skill-messages.json`), first five letters of each word, common words left out:

| | Right skill | Right to use none |
| --- | --- | --- |
| Same words | 4 of 13 | 10 of 11 |

None of the messages in Japanese, Spanish and French found its skill. Not used; a cheap cloud model is asked instead (`docs/PAID_AI.md`), which has not been measured.

## Before 0.25.0
- Memory: yes-or-no questions found 5 of 10 facts, choosing a line number 9 of 10. A first wording made small models refuse general questions.
- Long chats: a written summary took 225 seconds and lost names. The user's own words are kept instead.
- Reports: a second checking question about only the closest sentences was no better.
- Skills: a second question helps Llama and hurts Qwen, so each model is tried once.
- Search: EmbeddingGemma was better and faster than two other models.
- OCR: choosing the reading with the most text favoured duplicated text.
