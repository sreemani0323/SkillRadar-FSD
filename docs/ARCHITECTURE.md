# System design

## What it has to do

| Need | Target | How it's met |
|---|---|---|
| Answer "what fits me?" without a sign-up | Under 0.1 s per tap | Scored in the browser |
| Stay cheap | ₹0 a month | Three free tiers; most reads never reach the function or the database |
| Survive its own backend failing | Browsing keeps working | The CDN can serve the last good catalogue for a week |
| Fresh jobs | Once a day | Scheduled import |
| Never lose someone's tracker | No silent overwrites | Transactions, version numbers, history |

**Size today:** about 1,100 open jobs from 97 boards. The catalogue is roughly 490 KB, or 64 KB gzipped.

## High-level design

```mermaid
flowchart LR
  subgraph Daily["Write path, once a day"]
    GH[GitHub Actions] --> ATS[97 public job boards]
    ATS --> N[Normalise and extract skills] --> DB[(Postgres on Neon)]
    DB --> AL[Match alerts] --> DB
  end
  subgraph Reads["Public read path"]
    B[Browser: search, score, plan] -->|/api/catalog| CDN[Vercel CDN]
    CDN -->|miss or refresh| FN[Function: Hono API] --> DB
  end
  B -->|sign-in, tracker, alerts| FN
```

**The main decision: publish a catalogue, don't answer queries.** Jobs change once a day, and every public screen (fit, search, demand, plan) is a different view of the same list. So the server publishes that list once and the browser computes the views.

| | Before | After |
|---|---|---|
| Public endpoints | 6 (`jobs`, `pool`, `overview`, `market`, `plan`, `news`) | 1, plus one job's text |
| A search | 0.4 s warm and 1.4–2.6 s cold, measured from India | No request |
| Database work | Every search, filter and plan | A cache refresh |
| Search and alerts | Two implementations, in SQL and TypeScript | One, `shared/filter.ts` |

The function runs in Washington, near the database, while the users are in India. Moving public reads to the CDN avoids that trip. Sign-in, tracker and alerts still make it, at about 0.4 s.

**What this costs.** Everyone downloads every open job. That's fine for thousands and wrong for a hundred thousand. Around 10,000 jobs (about 600 KB gzipped) the catalogue should be split by role, and beyond that search belongs on the server again.

## Low-level design

### Modules

| Module | Responsibility | Used by |
|---|---|---|
| `shared/extract.ts` | Text to skills, years, level, place | Import, résumé reader, "Check any job" |
| `shared/filter.ts` | Whether a job matches some filters | Jobs page, alerts |
| `shared/match.ts` | Scoring, one skill away, the planner | Every screen |
| `server/ingest/` | Fetch, normalise, store, alert | The daily run |
| `server/jobs.ts` | Build the catalogue | API, alerts |
| `web/src/catalog.ts` | Load it once, derive counts | Every screen |

`shared/` does no I/O, so the same function runs on both sides and is tested once.

### Data

```mermaid
erDiagram
  companies ||--o{ jobs : posts
  jobs ||--o{ job_skills : asks_for
  users ||--o{ sessions : has
  users ||--o{ applications : tracks
  jobs |o--o{ applications : about
  applications ||--o{ application_events : history
  users ||--o{ alerts : sets
  users ||--o{ notifications : receives
```

- `applications` copies the title, company and link, so a tracked job outlives its posting.
- `jobs (company_id, external_id)` is unique, which makes the import safe to repeat.
- Indexes on `jobs` are partial, covering open jobs only.

### The planner's inverted index

Trying a skill used to rescore every job. An index from skill to the jobs asking for it means only those are visited, with a running total per job.

| Jobs | Before | After |
|---|---|---|
| 249 | 24.6 ms | 3.8 ms |
| 1,046 | 140 ms | 9.0 ms |

Both versions chose the same skills in 50 of 50 comparisons on real jobs. This is what made it possible to delete the plan endpoint.

### Caching

`public, max-age=60, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=604800`

After 30 minutes the next visitor still gets an instant answer while the CDN refreshes behind it. If that refresh fails, the old copy stays for up to a week. Responses that depend on who is asking are `no-store`.

### Consistency

- **Two tabs**: an application carries a version; a stale edit gets a 409.
- **Alerts**: the watermark moves in the transaction that writes the notification, under a row lock, so overlapping runs can't notify twice.
- **Import**: one transaction per board, so one failure can't affect the others.

## When things fail

| Failure | What happens |
|---|---|
| Database or function down | The CDN keeps serving jobs. Tracker and sign-in show an error with a retry |
| One board down | Its jobs stay as they were, and the footer shows how many answered |
| A board returns nothing | Treated as an outage; nothing is closed |
| Import stops running | `/api/health` returns 503 after 48 hours, and the footer says so after 3 days |
| A page crashes | The visitor can reload, and the error reaches the server log |
| A release lands while a tab is open | The page reloads itself once to pick up the new files |

## Releasing

CI runs types, unit and API tests on real Postgres, then browser tests on two screen sizes with accessibility checks.

Migrations run as soon as they reach `main` and must keep the running version working. Things are added in one release and removed in a later one. **Waiting to be removed:** `jobs.search` and the `news` table.

## Known limits

- **No email.** There's no address verification, and alerts appear only in the app. Password resets use a recovery code instead.
- **Reading postings isn't perfect.** On 60 postings it hadn't seen, it scored 89% on must-haves, before a further round of fixes. The [design notes](DESIGN.md#extracting-skills) explain the measurement and its limits.
- **The import depends on GitHub's scheduler**, which has started hours late, and which pauses after 60 days without repository activity.
- **Cold starts** remain for the first personal request after a quiet spell, because the free database sleeps.
