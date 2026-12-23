# Design notes

What was decided, why, and where it falls short.

## The planner

**Problem.** Given the skills you have, choose *k* more that open up the most jobs.

**Why not count unlocked jobs directly?** Most postings need several skills you lack, so adding any single one usually unlocks nothing. A greedy search sees a flat landscape and can't choose.

**What it does.** Each job contributes `min(score, 0.6) / 0.6`, so partial progress counts and there is no credit for going past "strong match". Weighted coverage is monotone and submodular (each new skill helps less, the more you already have), and capping it with a concave function preserves that. For such functions greedy selection is guaranteed at least 1 − 1/e ≈ 63% of the best achievable gain (Nemhauser, Wolsey and Fisher, 1978). Finding the true optimum is NP-hard in general.

**Check.** `tests/match.test.ts` compares greedy with brute force on 150 random markets and fails if the bound is ever broken.

**A bug worth remembering.** The first version credited a skill with everything it implies. Helm implies Kubernetes, which implies Docker, so "learn Helm" collected all three and always won. Now a step is credited only for itself, and the chosen set is ordered so prerequisites come first.

**Cost.** O(k · skills · requirements). About 50–100 ms for early-career jobs and 300 ms for all of them on a laptop.

## Scoring

- Must-haves weigh 1, nice-to-haves 0.35. The weights and the 60% threshold are judgement calls, not fitted to hiring outcomes.
- "Java, Python or Go" is one requirement that any of the three satisfies.
- Knowing Spring Boot implies Java, transitively.
- Postings naming fewer than three skills aren't scored. Before that rule, a senior SAP role that happened to mention one common skill topped the list at 100%.

There is one implementation, in `shared/match.ts`. The server ranks with it and the browser explains with it, so they can't disagree. Sorting by match scores every filtered job in memory, which is fine for thousands. At hundreds of thousands it should move to a precomputed table or into SQL.

## Extracting skills

Rules, not a language model: free, instant, reproducible and testable. Ambiguous words get their own patterns, so "Go" doesn't match "go-to-market" and "R" doesn't match "R&D". Section headings decide whether something is required, preferred or company boilerplate.

**Limits.** It only knows the skills in `shared/taxonomy.ts` and it misses paraphrases. Accuracy has been checked by reading samples and by unit tests, not measured on a labelled set. That would be the first thing to add.

## Ingestion

- **Isolated**: each board has its own transaction, so one failing source can't affect the others.
- **Idempotent**: a content hash skips unchanged postings. The hash carries a version, so improving the rules re-reads everything.
- **Cautious about closing**: a job closes when its board no longer lists it, unless the board came back empty, which is nearly always an outage.
- **Deduplicated**: repeat postings of one opening in the same city are stored but counted once.
- **Alerts**: each has a watermark, moved in the same transaction that writes the notification, so overlapping runs can't notify twice.

**Coverage.** These boards lean senior. Few postings are explicitly for freshers, so the app also offers "up to 3 years, or not stated". Companies on Workday or their own career sites are missing.

## Security

- Passwords use scrypt with a random salt. Unknown emails go through the same work, so timing doesn't reveal who has an account.
- Session cookies are HttpOnly and SameSite=Lax; only a hash of each token is stored.
- Writes with a foreign `Origin` are refused.
- Rate limits live in Postgres because serverless instances share no memory.
- Employer HTML is reduced to plain text on the way in, and a strict Content-Security-Policy backs that up.
- Every query on personal data is scoped by user, and tests cover one person trying to reach another's records.

**Not done**: email verification, password reset and email alerts. All three need a mail provider.

## Editing from two tabs

Applications carry a version number. An update naming an old version gets a 409 instead of overwriting. Within one tab, changes are queued so quick successive edits don't conflict with each other.

## What changed from version 1

Version 1 was a static page. It made no network requests, and its listings, match scores, trends and news were all typed in by hand. Confirmed faults included script injection through the skill box, tracker changes lost on navigation, buttons with nothing attached, `python` and `Python` counted separately, and dark-mode charts drawn in the light theme's text colour. None of its code remains.
