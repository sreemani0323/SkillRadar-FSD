# SkillRadar

**Which skill should you learn next?** Enter what you know, or drop in a résumé. SkillRadar reads live tech job postings in India and works out the order of skills that opens up the most of them.

![The planner](docs/plan.png)

- **Plan**: an optimised route of up to five skills, with the number of jobs you'd strongly match after each one.
- **Jobs**: search and filters over live postings, ranked by how much of each one you cover, with the gaps spelled out.
- **Market**: what's asked for, how that shifts by month, and which skills appear together.
- **Tracker and alerts**: an application board with history, and notifications when new jobs fit. One click as a guest; register later and keep everything.
- **News**: Hacker News stories about the skills it tracks.

Every number comes from real postings. They are read from the public job-board APIs of 67 company boards (Greenhouse, Lever, Ashby and SmartRecruiters). Nothing is scraped and no API keys are needed.

## Run it

Needs Node 22 or newer. No database to install: development uses Postgres compiled to WebAssembly.

```
npm install
npm run dev
```

Open http://localhost:5173. The first start loads live jobs, which takes about a minute.

| Command | What it does |
|---|---|
| `npm run ingest` | Refreshes jobs, alerts and news |
| `npm run typecheck` | Type-checks everything |
| `npm test` | Unit, API and ingestion tests. Set `TEST_DATABASE_URL` to use a real Postgres server |
| `npm run build` then `npm run test:e2e` | Browser tests on desktop and phone sizes, with accessibility checks |

## How it fits together

```
GitHub Actions (daily) ──► job-board APIs ──► normalise ──► extract skills ──► Postgres (Neon)
                                                                                   │
Browser ──► Vercel CDN (React) ──► /api, one Vercel function (Hono) ───────────────┘
```

| Folder | Contents |
|---|---|
| `shared/` | Pure logic used by server and browser: taxonomy, text extraction, scoring, the planner |
| `server/` | API, sessions, SQL migrations and the ingestion pipeline |
| `web/` | React app |
| `tests/`, `e2e/` | Vitest and Playwright |

The reasoning behind the main decisions, and their limits, is in [docs/DESIGN.md](docs/DESIGN.md).

## Deploy for free

1. **Database.** Create a project at [neon.com](https://neon.com) and copy the *pooled* connection string.
2. **Jobs.** In the GitHub repository, add it under Settings → Secrets and variables → Actions as `DATABASE_URL`. Then open Actions → Refresh jobs → Run workflow. This creates the tables and loads the jobs, then repeats every morning. On a fork, enable Actions first.
3. **App.** Import the repository at [vercel.com](https://vercel.com), leave Root Directory empty, and add the same `DATABASE_URL` as an environment variable. `vercel.json` covers the rest.

GitHub pauses scheduled workflows after 60 days without repository activity; the Actions tab has a button to resume.
