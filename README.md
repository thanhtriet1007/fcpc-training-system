# FCPC Training System

A self-hosted competitive programming training platform for individuals and ICPC teams. The system aggregates submission history from multiple online judges, tracks daily practice goals with an accumulating penalty model, provides weakness analysis via a one-parameter Rasch ability model, and offers an Esports Arena (Pick & Ban Draft, Lockout, Tug-of-War, Broadcast View) alongside a full problem workspace with remote submission.

![FCPC Esports Arena Broadcast](docs/esports_demo.png)

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [System Requirements](#2-system-requirements)
3. [Local Development Setup](#3-local-development-setup)
4. [Environment Variables](#4-environment-variables)
5. [Features](#5-features)
   - [5.1 Submission History Synchronization](#51-submission-history-synchronization)
   - [5.2 Daily Goal and Penalty Engine](#52-daily-goal-and-penalty-engine)
   - [5.3 Weakness Analyzer](#53-weakness-analyzer)
   - [5.4 Problem Archive and Statement Viewer](#54-problem-archive-and-statement-viewer)
   - [5.5 Remote Code Submission](#55-remote-code-submission)
   - [5.6 Virtual Contest Arena](#56-virtual-contest-arena)
   - [5.7 Contest Calendar](#57-contest-calendar)
   - [5.8 Topics Hub](#58-topics-hub)
6. [API Reference](#6-api-reference)
7. [Database Schema](#7-database-schema)
8. [Production Deployment](#8-production-deployment)
9. [Running Tests](#9-running-tests)

---

## 1. Architecture Overview

The system follows a two-process monorepo layout.

```
FCPC_Training_System/
├── apps/
│   ├── worker/          # Python 3.12 / FastAPI backend
│   │   ├── app/
│   │   │   ├── adapters/        # Per-judge HTTP clients (Codeforces, AtCoder, LeetCode, VJudge, VNOJ, CSES, CLIST)
│   │   │   ├── analytics/       # Rasch ability model and taxonomy engine
│   │   │   ├── arena/           # Virtual contest & Esports Arena engines
│   │   │   ├── routers/         # FastAPI route handlers
│   │   │   ├── services/        # Business logic (sync, goals, statements, contests)
│   │   │   ├── config.py        # Settings loaded from environment variables
│   │   │   ├── db.py            # SQLAlchemy engine and session factory
│   │   │   ├── main.py          # Application entrypoint; schema migrations
│   │   │   ├── models.py        # ORM models
│   │   │   ├── schemas.py       # Pydantic request/response schemas
│   │   │   └── security.py      # JWT creation and verification
│   │   ├── tests/
│   │   │   └── test_core.py     # Pytest test suite (10 tests)
│   │   └── requirements.txt
│   ├── extension/       # Manifest V3 Chrome/Edge extension for VJudge/VNOJ cookie auto-sync
│   └── web/             # Next.js 15 / React 19 frontend
│       ├── src/
│       │   ├── app/             # App Router pages
│       │   ├── components/      # Shared UI components
│       │   ├── lib/
│       │   │   ├── api.ts       # Typed fetch wrapper with offline detection
│       │   │   └── auth.tsx     # AuthContext with offline resilience
│       │   └── styles/
│       │       └── hoobank-theme.css  # Global dark-mode theme
│       └── next.config.ts       # API proxy rewrite to backend
├── docker-compose.yml
├── .env.example
└── README.md
```

The Next.js frontend communicates with the FastAPI backend exclusively through its own `/api/*` rewrite proxy, which forwards requests to `INTERNAL_WORKER_URL`. This means no CORS issues arise in production when both processes are co-located, and the frontend origin is the single public entry point.

For local development, both processes run independently on `localhost:3000` (frontend) and `localhost:8000` (backend), with the Next.js dev server proxying `/api/*` to the backend.

---

## 2. System Requirements

**Backend**

| Dependency | Minimum version |
|---|---|
| Python | 3.12 |
| pip | 23+ |

Required Python packages are listed in `apps/worker/requirements.txt`. Key dependencies include FastAPI, Uvicorn, SQLAlchemy 2, httpx, bcrypt, python-jose, and beautifulsoup4.

**Frontend**

| Dependency | Minimum version |
|---|---|
| Node.js | 20 LTS |
| npm | 10+ |

**Optional (Docker deployment only)**

| Dependency | Version used |
|---|---|
| Docker Engine | 24+ |
| Docker Compose | V2 |
| PostgreSQL | 16 |
| Redis | 7 |

For local development without Docker, SQLite is used as the database and Redis is optional. The backend falls back to an in-process LRU cache when Redis is unavailable.

---

## 3. Local Development Setup

### 3.1 Backend

```powershell
cd d:\FCPC_Training_System\apps\worker

# Create and activate a virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt

# Copy environment file and edit as needed (optional for local SQLite dev)
copy ..\..\.env.example ..\..\.env

# Start the development server
python -m uvicorn app.main:app --reload --port 8000
```

The backend will initialize the SQLite database at the path specified by `DATABASE_URL` on first startup. Without a `.env` file, it defaults to `apps/worker/fcpc_dev.db`. Schema migrations (adding new columns) are applied automatically in `main.py` via `_ensure_schema_migrations()`.

### 3.2 Frontend

```powershell
cd d:\FCPC_Training_System\apps\web

# Install Node dependencies
npm install

# Start the development server
npm run dev
```

The frontend will be available at `http://localhost:3000`. All `/api/*` requests are proxied to `http://127.0.0.1:8000` as configured in `next.config.ts`.

### 3.3 Initial Data Load

After starting the backend, trigger a full problem catalog import via the API:

```bash
# Import all platforms (may take several minutes)
curl -X POST http://localhost:8000/api/problems/refresh

# Or import specific platforms (comma-separated)
curl -X POST "http://localhost:8000/api/problems/refresh?platforms=codeforces,atcoder"
```

Supported platforms for catalog import: `codeforces`, `atcoder`, `leetcode`, `vnoj`, `cses`.

Expected catalog sizes after a full import:

| Platform | Approximate problem count |
|---|---|
| Codeforces | 11,500+ |
| AtCoder | 10,000+ |
| LeetCode | 3,300+ |
| VNOJ | 4,300+ |
| CSES | 400 |

---

## 4. Environment Variables

All variables are read from a `.env` file at the repository root, or from the process environment. Copy `.env.example` to `.env` and set the values appropriate for your deployment.

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | `sqlite:///./fcpc_dev.db` | SQLAlchemy connection string. Use `sqlite:///./fcpc_dev.db` for local development or `postgresql+psycopg://user:pass@host/db` for production. |
| `REDIS_URL` | No | `redis://localhost:6379/0` | Redis connection string for distributed caching. If Redis is unreachable, the backend falls back to an in-process cache. |
| `JWT_SECRET` | Yes | (none) | Secret key used to sign JWT tokens. Must be a long, random string in production. |
| `JWT_EXPIRE_MINUTES` | No | `43200` | Token lifetime in minutes. Default is 30 days. |
| `CLIST_USERNAME` | No | (empty) | Username for the CLIST.by API, used to fetch the contest calendar. |
| `CLIST_API_KEY` | No | (empty) | API key for CLIST.by. Without this, the contest calendar falls back to direct scraping of Codeforces and AtCoder. |
| `NEXT_PUBLIC_API_URL` | No | (empty) | Overrides the frontend API base URL. Leave empty to use the Next.js same-origin `/api` rewrite. |
| `INTERNAL_WORKER_URL` | No | `http://127.0.0.1:8000` | The internal URL the Next.js server uses to proxy `/api/*` requests to the backend worker. |
| `CORS_ORIGINS` | No | `http://localhost:3000` | Comma-separated list of allowed CORS origins. Set to your production domain in production. |

---

## 5. Features

### 5.1 Submission History Synchronization

The system periodically fetches accepted and attempted submissions from each connected judge and stores them in a normalized local database. Each user registers their handle for each platform in their profile settings.

Supported platforms and fetch mechanisms:

| Platform | Mechanism |
|---|---|
| Codeforces | Official REST API (`/api/user.status`) |
| AtCoder | kenkoooo AtCoder Problems API (unofficial, public) |
| LeetCode | GraphQL API (`submissionList` query) |
| VJudge | `solveDetail` and `status` endpoints with session cookie |
| VNOJ (`oj.vnoi.info`) | HTML scraper + manual fallback |

Synchronization is triggered manually from the Goals page ("Sync Now" button), via `POST /api/sync/run`, or automatically every 30 minutes via the background scheduler. The sync engine deduplicates submissions by `(user_id, platform, external_sub_id)` and updates the user's daily goal progress and weakness analytics.

### 5.2 Daily Goal and Penalty Engine

Each user defines a daily problem-solving goal consisting of:

- A base target number of accepted solutions per day (`base_target`).
- Minimum problem ratings per judge (`min_rating_cf`, `min_rating_atcoder`) and eligibility flags (`allow_leetcode_medium_plus`, `allow_vnoj_any`) to filter out trivially easy problems.
- Rest day toggles (`POST /api/goals/rest-day`) to mark today as a rest day without breaking the streak.
- A configurable penalty multiplier (`penalty_multiplier`) and optional debt cap (`max_debt_cap`) for missed days.

**Penalty accumulation model:** If a user fails to meet the daily target, the deficit (called `carried_debt`) carries forward to the next non-rest day, multiplied by the configured penalty coefficient. This continues until the debt is cleared. The debt chain is recomputed from scratch on every reconciliation pass to ensure correctness regardless of how many times the backend is restarted or how long it has been offline.

**Streak computation:** The current streak and best-ever streak are computed by scanning the full `DailyGoalLog` history on every reconciliation, rather than relying on a cached counter. This prevents inflation from repeated refreshes.

**Offline resilience:** The frontend caches the most recent goal state to `localStorage` under the key `fcpc_cached_goal_{userId}`. When the backend is unreachable, the cached state is displayed with a visual indicator. The goal state is refreshed automatically every 8 seconds and on `window focus` and `online` events once connectivity is restored.

### 5.3 Weakness Analyzer

The analytics engine models each user's ability across 12 topic categories (e.g., Dynamic Programming, Graph Theory, Data Structures, Geometry) using a one-parameter Rasch Item Response Theory model combined with a time-based freshness decay.

For each topic, the engine computes:

- An estimated ability score derived from the user's acceptance rate on problems of varying difficulty.
- A freshness factor that decreases the score over time if the user has not recently practiced in that topic.
- A bottleneck rating: the problem rating at which the user's acceptance rate drops below 50%.
- A list of recommended next problems based on the gap between current ability and the next difficulty tier.

Mistake notes can be attached to any submission and are displayed alongside the topic breakdown on the analytics page.

### 5.4 Problem Archive and Statement Viewer

The problem archive stores problem metadata (title, platform, difficulty rating, topic tags) for all supported platforms. Problems can be browsed, filtered by topic, and searched by title or external ID.

Each problem has a full-page workspace (`/problems/{platform}/{external_id}`) consisting of a split-pane layout: the left pane displays the rendered problem statement and the right pane contains a code editor with language selection and remote submission controls.

**Statement fetching and caching:** Problem statements are fetched on demand from the source judge and cached in the database (`problems.statement_json`, `problems.statement_updated_at`). Subsequent views load from cache without a network request. A "Refresh" button allows forcing a re-fetch.

Supported statement sources:

| Platform | Fetch method |
|---|---|
| AtCoder | Direct HTML scrape of `atcoder.jp/contests/.../tasks/...` |
| CSES | Direct HTML scrape of `cses.fi/problemset/task/...` |
| LeetCode | GraphQL query (`questionContent` field) |
| Codeforces | VJudge mirror (`/problem/description/{key}`) |
| VNOJ | VJudge mirror (`/problem/description/{key}`) |

**Math rendering:** The backend sanitizer normalizes all platform-specific math delimiters (Codeforces `$$$...$$$`, VNOJ `~...~`, CSES `<span class="math ...">`, AtCoder `<var>`) to standard `$...$` and `$$...$$` delimiters. The frontend renders all math using KaTeX via `renderMathInElement` and direct `katex.render` calls on matching DOM elements.

### 5.5 Remote Code Submission

Users can submit code directly from the problem workspace without leaving the application. Submission is routed through VJudge's remote judge infrastructure, which forwards the code to the target judge and polls for the verdict.

The submission flow:

1. The user writes or pastes code in the editor and selects a language.
2. The frontend posts to `POST /api/submit`.
3. The backend authenticates with VJudge using the user's stored session cookie, submits the code, and begins polling the VJudge status endpoint.
4. The verdict (Accepted, Wrong Answer, Time Limit Exceeded, Compile Error, etc.) is returned to the frontend along with runtime and memory usage.
5. On an Accepted verdict, the submission is recorded locally and the daily goal progress is updated.

Supported judges for remote submission: Codeforces, AtCoder, VNOJ, CSES, UVA, SPOJ, and all other judges available through VJudge.

### 5.6 Virtual Contest Arena

The Virtual Arena allows users to simulate competitive programming contests in a controlled environment.

Two contest modes are supported:

**Mashup Contest:** The system selects a set of problems not previously solved by the participant(s), optionally filtered by rating range and topic. The contest runs for a user-specified duration with a live scoreboard.

**Virtual ICPC / Codeforces Round:** The user selects a past official contest. The system replays the contest under ICPC scoring rules (20-minute penalty per wrong submission, scoreboard freeze in the final hour) or Codeforces scoring rules (time-decay points). A virtual rank is estimated by interpolating the participant's final score against the official leaderboard at the original contest time.

### 5.7 Contest Calendar

The contest calendar aggregates upcoming contests from Codeforces, AtCoder, LeetCode, and VNOJ. When a CLIST API key is configured, contests from additional platforms are included.

Each contest entry displays:

- Platform and contest name.
- Start time in the user's local timezone.
- Duration and a countdown timer updated in real time.
- An `.ics` download link and a one-click "Add to Google Calendar" button.

A floating timer widget appears on all pages when a contest starts, displaying elapsed time and a link to the contest page.

### 5.8 Topics Hub

The Topics Hub provides a curated list of competitive programming topic categories, each linking to relevant external learning resources: VNOI Wiki, CP-Algorithms, USACO Guide, and Codeforces EDU sections. Users can attach personal notes and links to each topic category.

---

## 6. API Reference

All endpoints are prefixed with `/api`. Authentication is performed via a Bearer JWT token in the `Authorization` header, obtained from `POST /api/auth/login`.

### Authentication

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` | Create a new user account. |
| POST | `/api/auth/login` | Authenticate and receive a JWT token. |
| GET | `/api/auth/me` | Return the authenticated user's profile. |
| PATCH | `/api/auth/preferences` | Update display name, timezone, or theme preference. |
| PUT | `/api/auth/handles` | Update linked judge handles and optional session cookies. |

### Problems

| Method | Path | Description |
|---|---|---|
| GET | `/api/problems` | List problems with pagination and filters. Query params: `search`, `platform`, `topic`, `min_rating`, `max_rating`, `include_unrated`, `hide_solved`, `pick_random`, `limit`, `offset`. |
| GET | `/api/problems/{platform}/{external_id}/statement` | Fetch or return cached problem statement. Query params: `refresh` (bool), `desc_key` (VJudge description key). |
| POST | `/api/problems/refresh` | Start background problem catalog import/refresh. Query params: `platforms` (comma-separated), `background` (default `true`). |
| GET | `/api/problems/refresh/status` | Poll background catalog import status and counts. |

### Submissions and Sync

| Method | Path | Description |
|---|---|---|
| GET | `/api/submissions` | List the user's submission history. |
| POST | `/api/sync/run` | Trigger a submission history sync for the authenticated user. Query param: `platform`. |
| POST | `/api/sync/manual` | Record a manual submission override. |

### Remote Submission (VJudge / VNOJ)

| Method | Path | Description |
|---|---|---|
| POST | `/api/submit/vjudge/auth` | Authenticate VJudge via credentials or session cookie. |
| POST | `/api/submit/session-sync` | Receive fresh VJudge/VNOJ session cookies from the browser extension. |
| POST | `/api/submit/vjudge/keepalive` | Ping VJudge `/user/checkLogInStatus` and save rotated cookies. |
| GET | `/api/submit/vjudge/remote-ojs` | List supported remote judges on VJudge. |
| GET | `/api/submit/vjudge/remote-accounts` | Check linked VJudge remote judge bindings. |
| GET | `/api/submit/vjudge/problem/{oj}/{prob_code}` | Fetch problem statement metadata directly from VJudge. |
| GET | `/api/submit/vjudge/solve-detail/{username}` | Fetch solved/attempted sets for a VJudge username. |
| POST | `/api/submit/remote` | Submit code to a remote judge (`vjudge` or `vnoj_direct`). |
| GET | `/api/submit/jobs` | List recent remote submit jobs. |
| GET | `/api/submit/jobs/{job_id}/poll` | Poll verdict status for a remote submit job. |

### Goals

| Method | Path | Description |
|---|---|---|
| GET | `/api/goals/today` | Get today's goal progress, including debt and streak. |
| PUT | `/api/goals/config` | Update daily goal configuration. |
| GET | `/api/goals/history` | Get the daily goal log history. Query param: `limit`. |
| GET | `/api/goals/heatmap` | Get 365-day activity heatmap data. Query param: `days`. |
| POST | `/api/goals/rest-day` | Toggle today as a rest day. |

### Analytics

| Method | Path | Description |
|---|---|---|
| GET | `/api/analytics/overview` | Return global ability, per-topic mastery, rating buckets, top weaknesses, and recommended problems. |
| GET | `/api/analytics/mistakes` | List the user's mistake notes. |
| POST | `/api/analytics/mistakes` | Create a mistake note for a problem. |
| DELETE | `/api/analytics/mistakes/{note_id}` | Delete a mistake note. |

### Contests

| Method | Path | Description |
|---|---|---|
| GET | `/api/contests` | List contests from configured sources. Query params: `platform`, `status` (`upcoming`, `past`, `all`). |
| POST | `/api/contests/refresh` | Force refresh the contest calendar. |
| GET | `/api/contests/cf-past` | List past Codeforces contests for virtual replay. |
| POST | `/api/contests/{contest_id}/bookmark` | Toggle bookmark on a contest. |
| GET | `/api/contests/{contest_id}/ics` | Download an `.ics` calendar file for a contest. |

### Virtual & Esports Arena

| Method | Path | Description |
|---|---|---|
| GET | `/api/esports/matches` | List Esports matches, user ELO stats, and global ELO leaderboard. |
| POST | `/api/esports/matches` | Create an Esports match (`lockout` / `tug_of_war`, optional Pick & Ban Draft, Ghost Pacer or Live Handles). |
| GET | `/api/esports/matches/{match_id}` | Get full match state, draft board, eval bar, timeline, and commentary (public spectator access). |
| POST | `/api/esports/matches/{match_id}/draft` | Submit a Ban, Pick, Ace (`1.5x`), or Auto-Complete draft action. |
| POST | `/api/esports/matches/{match_id}/sync` | Sync Home/Away submissions and recompute eval bar, momentum timeline, and commentary. |
| POST | `/api/esports/matches/{match_id}/finish` | Finish a match early and settle ELO. |
| POST | `/api/virtual/mashup` | Create a new Mashup virtual contest session. |
| POST | `/api/virtual/cf-import` | Create a virtual contest from a past Codeforces round. |
| POST | `/api/virtual/icpc-create` | Create an ICPC-style virtual contest session. |
| GET | `/api/virtual/sessions` | List the user's virtual contest sessions. |
| GET | `/api/virtual/sessions/{session_id}` | Get the current state of a virtual contest session. |
| POST | `/api/virtual/sessions/{session_id}/check` | Re-check submissions and update virtual scoreboard. |
| POST | `/api/virtual/sessions/{session_id}/finish` | End the virtual contest and compute final standings. |

### Topics

| Method | Path | Description |
|---|---|---|
| GET | `/api/topics` | List all topic categories with curated and custom articles and user mastery. |
| POST | `/api/topics/{slug}/articles` | Add a custom article/note link to a topic category. |
| DELETE | `/api/topics/articles/{article_id}` | Delete a custom article link. |

---

## 7. Database Schema

The system uses SQLAlchemy ORM with SQLite in development and PostgreSQL in production. All schema changes are applied at startup via `_ensure_schema_migrations()` in `app/main.py`.

Key tables:

| Table | Description |
|---|---|
| `users` | User accounts, hashed passwords, display name, timezone, theme preference, and Esports ELO/W-L stats. |
| `linked_handles` | Per-user linked online judge handles, sync status, and optional session cookies. |
| `problems` | Problem metadata: platform, external ID, title, rating, tags, canonical topics, `statement_json`, `statement_updated_at`. |
| `submissions` | Normalized submission records linked to `users` and `problems`. |
| `remote_submit_jobs` | Remote submission queue and verdict polling state (`vjudge` / `vnoj_direct`). |
| `daily_goal_configs` | Per-user daily goal parameters: base target, rating thresholds, penalty multiplier, debt cap, streaks. |
| `daily_goal_logs` | One row per user per calendar day: solved count, carried debt, next-day debt, status (`pending`, `completed`, `penalized`, `rest`). |
| `topic_categories` | Curated competitive programming topic taxonomy. |
| `topic_articles` | Curated and user-added learning resource links per topic. |
| `topic_mastery_snapshots` | Cached per-user, per-topic Rasch ability estimates and error rates. |
| `contest_calendar` | Upcoming and past contests with bookmark lists. |
| `virtual_sessions` | Virtual contest sessions with problem set, team handles, ghost standings, and result snapshots. |
| `esports_matches` | Esports 1v1/Team matches (`lockout`, `tug_of_war`), draft state, momentum timeline, commentary events, and snapshots. |
| `mistake_notes` | Per-user mistake tags and markdown notes linked to problems. |

---

## 8. Production Deployment

### Docker Compose (PostgreSQL + Redis)

```bash
cp .env.example .env
# Edit .env: set DATABASE_URL to PostgreSQL, JWT_SECRET, CLIST_API_KEY, CORS_ORIGINS

docker compose up --build -d
```

The `docker-compose.yml` starts three services: `worker` (FastAPI on port 8000), `web` (Next.js on port 3000), and `db` (PostgreSQL 16). Redis is included as an optional fourth service and is automatically used when `REDIS_URL` is set.

### Security Checklist for Production

- Set `JWT_SECRET` to a cryptographically random string of at least 64 characters.
- Set `JWT_EXPIRE_MINUTES` to an appropriate value (default is 43200, i.e. 30 days).
- Set `CORS_ORIGINS` to your production domain only; do not use `*`.
- Do not commit `.env` to version control. The `.gitignore` excludes it by default.
- Do not commit `fcpc_dev.db` or any SQLite database file; they are excluded by `.gitignore`.
- Rotate the VJudge session cookie stored in user profiles periodically, as it expires.

---

## 9. Running Tests

```powershell
cd d:\FCPC_Training_System\apps\worker
.\.venv\Scripts\Activate.ps1
python -m pytest tests/ -v
```

The test suite (`tests/test_core.py`) covers:

- JWT token creation and verification.
- Streak computation correctness across multiple reconciliation passes (idempotency).
- Retroactive debt correction when past-day outcomes change.
- Problem statement sanitization: XSS stripping, math delimiter normalization, URL rewriting, sample extraction, and database caching.

TypeScript type checking:

```powershell
cd d:\FCPC_Training_System\apps\web
npx tsc --noEmit
```

Both checks must pass before any commit to the main branch.
