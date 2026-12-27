# Design notes

What was decided, why, and where it falls short.

## The planner

**Problem.** Given the skills you have, choose *k* more that open up the most jobs.

**Why not count unlocked jobs directly?** Most postings need several skills you lack, so adding any single one usually unlocks nothing. A greedy search sees a flat landscape and can't choose.

**What it does.** Each job contributes `min(score, 0.6) / 0.6`, so partial progress counts and there is no credit for going past "strong match". Weighted coverage is monotone and submodular (each new skill helps less, the more you already have), and capping it with a concave function preserves that. For such functions greedy selection is guaranteed at least 1 − 1/e ≈ 63% of the best achievable gain (Nemhauser, Wolsey and Fisher, 1978). Finding the true optimum is NP-hard in general.

**Check.** `tests/match.test.ts` compares greedy with brute force on 150 random markets and fails if the bound is ever broken.

**A bug worth remembering.** The first version credited a skill with everything it implies. Helm implies Kubernetes, which implies Docker, so "learn Helm" collected all three and always won. Now a step is credited only for itself.

**Order.** Greedy picks the set, but its picking order is poor advice: it once put a skill worth one job ahead of one worth fifteen. Steps are now sorted by gain per unit of effort, with prerequisites first.

**Cost.** An inverted index keeps it under 10 ms for every open job on a laptop, so it runs in the browser. Numbers are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Scoring

- Must-haves weigh 1, nice-to-haves 0.35. The weights and the 60% threshold are judgement calls, not fitted to hiring outcomes.
- "Java, Python or Go" is one requirement that any of the three satisfies.
- Knowing Spring Boot implies Java, transitively.
- A skill in the job title is always a must-have. "C# & Angular Developer" once topped the list for someone who knew neither.
- "Up to 2 years" is the default. It used to be 3, which let in 95 jobs asking for "3–8 years".
- Postings naming fewer than three skills aren't scored. Before that rule, a senior SAP role that happened to mention one common skill topped the list at 100%.

There is one implementation, in `shared/match.ts`. The browser ranks with it and the daily alerts use it on the server, so they can't disagree.

## The interface

**Who it's for.** A final-year student or new graduate in India, often on a phone, asking "am I good enough, and what do I do today?". Their attention is short and their confidence may be low, so each screen answers one question and never says "fail".

| Finding | What it led to |
|---|---|
| Duolingo gained about 20% more daily users by [delaying sign-up](https://review.firstround.com/the-tenets-of-a-b-testing-from-duolingos-master-growth-hacker) | The full answer comes first. Saving a job makes a guest account; registering is optional |
| Job seekers [read the title first and skim the requirements](https://www.theladders.com/career-advice/shedding-light-on-the-job-search) | Titles lead every row. Requirements are a list of filled and empty bubbles, not a paragraph |
| Under [0.1 s feels instant](https://www.nngroup.com/articles/website-response-times/), and 1 s keeps a train of thought | Jobs are scored in the browser, so a tap needs no request. Loading text waits 0.4 s, so quick loads don't flicker |
| Effort rises [as a goal gets closer](https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal) | "1 skill away" jobs name the missing skill, and one next skill stands out |
| Recognising is easier than recalling | Common skills are there to tap; typing is for the rest |

**The look** is an OMR answer sheet, which every Indian student has filled in: white paper, green print, blue pen. A filled bubble always means "you have this". Highlighter yellow has one meaning, the skill to learn next. The theme is light only.

**Honest wording.** A match covers skills, not experience, so a well-matched job that asks for more than two years says so instead of "strong fit". Postings older than 90 days (419 of 1,139) are marked "May be filled", rank below every recent strong fit, can be hidden in one tap, and never trigger an alert. They stay listed because the company still lists them.

**What was removed, and why.** News (nobody comes here for it), demand by month (its own caption admitted the data was skewed), "34 times as often as chance" pairs (true, and useless to a student), and a separate alert form (a second copy of the job filters). "Check any job" took their place, because students find most jobs elsewhere.

**Not known yet.** These choices follow published findings. They haven't been tested with this app's own users, and watching five students use it would be the best next step.

## Extracting skills

Rules, not a language model: free, instant, reproducible and testable. Ambiguous words get their own patterns, so "Go" doesn't match "go-to-market" and "R" doesn't match "R&D". Section headings decide whether something is required, preferred, a duty or company boilerplate.

**A bug worth remembering.** Any skill named outside the nice-to-haves used to count as a must-have. One frontend role for beginners asked for six skills and was scored on ten, because its introduction mentions the company's Android and Flutter kits. Now a posting's own requirements list is the authority, unless it names only one skill.

**Another one.** Some boards strip line breaks, leaving "…using C#.Experience with Angular". A whole paragraph then read as one sentence, and a single "e.g." turned every skill in it into "any one of these will do". Run-together sentences are now split first.

**How accurate it is.** 120 real postings, at most three per company, were read and labelled, then compared with what the rules find. Half were used to find mistakes. The other half stayed unread until the first round of fixes was finished, so its first score is the fair one.

| On the 60 held-back postings | Before | First round, unseen | Now, no longer unseen |
| --- | --- | --- | --- |
| Skills found (F1) | 93.8% | **95.7%** | 98.5% |
| Must-haves (F1) | 88.0% | **88.8%** | 96.4% |
| Years of experience | 88.3% | **95.0%** | 100% |
| Average match score error | 4.6 points | **3.1 points** | 2.1 points |

The first round took must-haves from 90.9% to 95.0% on the half it was tuned on, but only from 88.0% to 88.8% on the unseen half: most of that gain was fitting to the examples. The unseen half then showed new kinds of mistake, such as "(AWS preferred, GCP acceptable)" making a whole line optional. Fixing those gave the last column, which will overstate accuracy on new postings. Expect something between the last two columns.

What to know about the labels:

- Claude read and labelled the postings, and no person has checked them yet.
- Labels for six postings in the tuning half were corrected after a first scoring, four of them because the reading copy had hidden lines. Every column uses the corrected labels. Five held-back levels were also changed to match the app's own definition of "fresher".
- Skills whose status was arguable are marked unclear and not scored.
- Half the sample was drawn from postings that looked junior or didn't state a level, because those matter most here.

`npm run accuracy` repeats the comparison, and `-- --list` prints every mistake. The labels are in `accuracy/labels.txt`. The postings' text belongs to the employers, so it isn't in the repository: `-- --load` copies it from your own database. CI doesn't have that text, so there the rules are guarded by one short written example per kind of mistake.

**Limits.** It only knows the skills in `shared/taxonomy.ts` and it misses paraphrases.

## Ingestion

- **Isolated**: each board has its own transaction, so one failing source can't affect the others.
- **Idempotent**: a content hash skips unchanged postings. The hash carries a version, so improving the rules re-reads everything.
- **Cautious about closing**: a job closes when its board no longer lists it, unless the board came back empty, which is nearly always an outage.
- **Deduplicated**: repeat postings of one opening in the same city are stored but counted once.
- **Alerts**: each has a watermark, moved in the same transaction that writes the notification, so overlapping runs can't notify twice.

**Coverage.** These boards lean senior. Few postings are explicitly for freshers, so the app also offers "up to 3 years, or not stated". 30 of the 97 boards were added because they had early-career openings. Fresher roles go stale quickly, so that list needs a review every few months. Boards on Workable were left out because its API throttles after a few requests. Companies on Workday or their own career sites are missing.

**Large campus recruiters.** PayPal, Ericsson and NVIDIA publish through Eightfold, whose robots.txt opens its job API to everyone. The API is not documented, so it could change. Most of their jobs are senior, so only those asking for up to 3 years, or not saying, are kept. The API refuses fast readers, so the three take turns at one request every three seconds. Microsoft and Qualcomm were tried too, but refuse after a few requests even at that pace, so they were left out. The first refusal stops that queue for the day: what was read is kept, nothing is closed, and the next run continues. Postings that were read and turned down are remembered, so later runs mostly read lists.

## Security

- Passwords use scrypt with a random salt. Unknown emails go through the same work, so timing doesn't reveal who has an account.
- Session cookies are HttpOnly and SameSite=Lax; only a hash of each token is stored.
- Writes with a foreign `Origin` are refused.
- Rate limits live in Postgres because serverless instances share no memory.
- Employer HTML is reduced to plain text on the way in, and a strict Content-Security-Policy backs that up.
- Every query on personal data is scoped by user, and tests cover one person trying to reach another's records.

- A forgotten password is reset with a one-time recovery code shown at sign-up. Only its hash is stored, and using it signs out every device.
- Anyone can download or delete everything held about them. Request logs leave out addresses, cookies and query strings.

**Not done**: email verification and email alerts. Both need a mail provider.

## Editing from two tabs

Applications carry a version number. An update naming an old version gets a 409 instead of overwriting. Within one tab, changes are queued so quick successive edits don't conflict with each other.

## What changed from version 1

Version 1 was a static page. It made no network requests, and its listings, match scores, trends and news were all typed in by hand. Confirmed faults included script injection through the skill box, tracker changes lost on navigation, buttons with nothing attached, `python` and `Python` counted separately, and dark-mode charts drawn in the light theme's text colour. None of its code remains.
