# SkillRadar

**Which tech jobs fit you today?** Tap the skills you have, or drop in a résumé. SkillRadar checks them against live tech job postings in India, shows which ones fit, and works out what to learn next.

**Live:** https://skill-radar-fsd-3ch7.vercel.app

![Skills on the left; on the right, every open job as a bubble placed by how well it fits](docs/plan.png)

- **Your fit**: every open job is one bubble, placed by how much of it you cover. Tap a skill and the bubbles move. Below are the jobs that fit, the ones a single skill away, and an optimised route of up to five skills to learn.
- **Jobs**: search and filters over live postings, ranked by how much of each one you cover, with the gaps spelled out. Watch any search, and new matches wait for you.
- **Check**: paste a posting from anywhere, such as LinkedIn or a campus notice, and see how you match. It never leaves your browser.
- **Demand**: which skills employers ask for, at your level.
- **Tracker**: an application board with history. One click as a guest; register later and keep everything.

![A pasted job description on the left, and which of its skills you have on the right](docs/check.png)

Every number comes from real postings. They are read from the public job-board APIs of 97 company boards (Greenhouse, Lever, Ashby, SmartRecruiters and Eightfold). No pages are scraped and no API keys are needed.

## Run it

Needs Node 22 or newer. No database to install: development uses Postgres compiled to WebAssembly.

```
npm install
npm run dev
```

Open http://localhost:5173. The first start loads live jobs, which takes about a minute.

| Command | What it does |
|---|---|
| `npm run ingest` | Refreshes jobs and alerts |
| `npm run typecheck` | Type-checks everything |
| `npm test` | Unit, API and ingestion tests. Set `TEST_DATABASE_URL` to use a real Postgres server |
| `npm run accuracy` | Scores the skill reader against 120 labelled postings. Add `-- --load` the first time |
| `npm run build` then `npm run test:e2e` | Browser tests on desktop and phone sizes, with accessibility checks |

## How it fits together

```
GitHub Actions (daily) ──► job-board APIs ──► normalise ──► extract skills ──► Postgres (Neon)
                                                                                   │
Browser ◄── Vercel CDN ◄── catalogue of open jobs, cached ◄── one function (Hono) ◄┘
   └── searches, scores and plans on the device
```

| Folder | Contents |
|---|---|
| `shared/` | Pure logic used by server and browser: taxonomy, text extraction, filters, scoring, the planner |
| `server/` | API, sessions, SQL migrations and the ingestion pipeline |
| `web/` | React app |
| `tests/`, `e2e/` | Vitest and Playwright |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) covers the system design: high level, low level, failures and limits. [docs/DESIGN.md](docs/DESIGN.md) covers the matching, the interface and the reasons behind them.

## Deploy for free

1. **Database.** Create a project at [neon.com](https://neon.com) and copy the *pooled* connection string.
2. **Jobs.** In the GitHub repository, add it under Settings → Secrets and variables → Actions as `DATABASE_URL`. Then open Actions → Refresh jobs → Run workflow. This creates the tables and loads the jobs, then repeats every day. On a fork, enable Actions first.
3. **App.** Import the repository at [vercel.com](https://vercel.com), leave Root Directory empty, and add the same `DATABASE_URL` as an environment variable. `vercel.json` covers the rest.

4. **Monitoring (optional).** Point a free uptime monitor at `/api/health`. It fails if the database is down or no import has finished for 48 hours.

GitHub pauses scheduled workflows after 60 days without repository activity; the Actions tab has a button to resume.
