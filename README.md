# Vision CSE — Official Club Platform

The official full-stack platform for **Vision CSE** (Computer Science & Engineering Society, MANIT Bhopal). It powers the main public website, event registrations and operations, recruitment portal, and **Vision Arena** (coding contests & assessments).

- **Website:** `https://visioncse.in`
- **Arena Subdomain:** `https://arena.visioncse.in`
- **Instagram:** `https://www.instagram.com/vision.cse.nitb`

---

## Architecture & Modules

The repository contains four main areas:

| Directory | Stack | Purpose |
| :--- | :--- | :--- |
| **`frontend/`** | React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router 7 | Unified SPA serving the main site (`visioncse.in`), Events & Participant Portal, Recruitment, and Arena (`arena.visioncse.in` subdomain-aware routing). |
| **`events-backend/`** | Python, FastAPI, SQLAlchemy 2, PostgreSQL / SQLite, Argon2id, Resend | Standalone Events API: RBAC (`superadmin`, `admin`, `moderator`, `user`), MANIT `@stu.manit.ac.in` OTP/link verification, paid/free tiers, multi-day QR attendance, PDF certificates, coupons, gallery, feedback, and email broadcasts. |
| **`backend/`** | Node.js 22, Express, TypeScript, Prisma, PostgreSQL, Redis, MinIO | Dedicated **Vision Arena** API (`/api/v1/arena`) for coding contests, Judge0 execution, MCQ assessments, submissions, and Google Sign-In. |
| **`supabase/`** | Supabase SQL schema & migrations | Database schema and migrations used by the **Recruitment** portal. |

### Repository Layout

```text
vision-cse/
├── frontend/                       # React + TypeScript + Vite SPA
│   ├── public/                     # Static assets & MSW mock service worker
│   └── src/
│       ├── config/                 # Site constants & feature flags (e.g. RECRUITMENT_OPEN)
│       ├── features/
│       │   ├── home/               # Landing page, /team, /gallery, /past-events
│       │   ├── admin/              # Direct Event Admin login portal (/admin)
│       │   ├── events/             # Registration flows, Participant Portal & /event/admin
│       │   ├── recruitment/        # Recruitment landing/form & /recruitment/admin
│       │   └── arena/              # Contests, coding workspace, assessments & /arena/admin
│       ├── mocks/                  # Development-only MSW handlers
│       └── routes/AppRoutes.tsx    # App & arena.* subdomain routing
├── events-backend/                 # FastAPI backend for Events & Participant Portal
│   ├── app/
│   │   ├── auth/                   # Realm-isolated JWTs, cookies & RBAC dependencies
│   │   ├── core/                   # Config, DB engine & auto-migrations
│   │   ├── models/                 # SQLAlchemy models
│   │   ├── modules/                # Routers (events, registrations, attendance, payments,
│   │   │                           #          certificates, coupons, teams, gallery,
│   │   │                           #          resources, feedback, emails, staff)
│   │   ├── schemas/                # Pydantic request/response schemas
│   │   └── services/               # Lifecycle date gates, pricing, mailer, PDF renderer
│   ├── scripts/                    # Local DB init & Argon2id password hash helper
│   ├── sql/                        # SQL seed scripts
│   ├── tests/                      # Pytest suite (35+ end-to-end & migration tests)
│   ├── HOSTING.md                  # Events backend hosting guide
│   └── README.md                   # Auth realms, cookies & FastAPI setup
├── backend/                        # Node.js + Express + Prisma API for Vision Arena
│   ├── prisma/                     # Prisma schema & migrations
│   ├── src/                        # Arena API source code
│   ├── docker-compose.yml          # Local Postgres, Redis & MinIO
│   ├── RUNBOOK.md                  # Arena operations runbook
│   └── README.md                   # Arena API & setup guide
├── supabase/                       # Recruitment schema & migrations
├── package.json                    # Root frontend scripts (dev, build, lint, preview)
├── vercel.json                     # Vercel config
└── wrangler.jsonc                  # Cloudflare deployment config
```

---

## Key Features

### Public Website (`visioncse.in`)
- **Homepage (`/`):** Club overview, live/upcoming events (`Starting Soon` / active registration CTAs), past events highlights, FAQs, and Vision Arena showcase.
- **Team (`/team`):** Organized by batch with centered member photography and placement/intern details.
- **Past Events (`/past-events`):** Event-specific photo galleries (`/events/:eventId/gallery`) separate from the general gallery.
- **Gallery (`/gallery`):** Curated society moments, Recruitment 2026, farewell party, workshops, and ongoing events with category filters.

### Events Platform & Admin Panel (`/event/admin`)
- **Three separate admin panels (no shared chooser):**
  - Event Admin: `/admin` → `/event/admin` (redirects `/events/admin` automatically)
  - Recruitment Admin: `/recruitment/admin/login` → `/recruitment/admin`
  - Arena Admin: `arena.visioncse.in/admin` (or `/arena/admin`)
- **RBAC:** `superadmin`, `admin`, and `moderator` staff realms isolated from participant `user` accounts via separate Argon2id password hashing, realm-scoped JWT signing secrets, `HttpOnly` cookies, and server-side session rotation/revocation.
- **MANIT & Non-MANIT Registration Flows:**
  - **MANIT students (`/events/:eventId/register/manit`):** Strict `@stu.manit.ac.in` verification via 6-digit OTP + direct magic link. Supports **Free (`₹0`)** instant confirmation or **Paid constant single fee** (no team option, no discount coupons, dedicated MANIT UPI ID + QR + payment screenshot review). Pricing is kept **hidden until after OTP/link verification succeeds**.
  - **Outside students (`/events/:eventId/register/outside`):** Supports **multiple admin-configured tiers** (Individual, Team of 3, Team of 5, custom sizes), per-tier UPI ID and exact-amount UPI QR upload, and coupon-specific QR swapping.
  - Separate **MANIT** and **Non-MANIT** classroom capacities (hidden publicly) and audience-scoped custom form fields.
  - Registration closing date (`reg_close_at`) is enforced server-side and kept hidden from public endpoints.
- **Multi-Day Attendance (QR Scan):**
  - Per-day records keyed by `(event_id, registration_id, attendance_date)` in IST — duplicate scans on the same day return `409`, while the same participant checks in fresh on each new event day.
  - Auto-expands `event.event_date` into `Day 1`, `Day 2`, …, `Day N` + `All Days Summary`, defaulting to today's live day.
  - **Strict event-day gate:** scanner and manual check-in stay locked before Day 1 and switch to read-only history after Day N.
  - Filters for `All`, `Present`, `Absent`, `All Days`, `Partial`, `MANIT`, and `Non-MANIT`, with per-day unmark and separate CSV exports (`Export View`, `MANIT CSV`, `Non-MANIT CSV`, `All-Days Present CSV`).
- **Payments & Coupons:** Screenshot-only manual UPI verification queue (`/event/admin/payments`) with approve/reject/resubmit (`/status`), plus fixed/percentage coupons with tier-specific QR codes.
- **Certificates (`/event/admin/certificates`):** Upload PNG/JPG/WEBP/PDF template, visually position participant name, batch-generate PDFs + ZIP export, and toggle between **at least 1 day attended** (default) or **ALL event days attended**.
- **Gallery, Resources, Feedback, Teams & Emails:**
  - Multi-photo gallery uploads (max 25/batch), optional captions, and Google Drive link support.
  - Moderator team & task assignment (`/event/admin/teams`).
  - Date-gated feedback form (auto-opens after event ends or via admin toggle).
  - Admin-only email broadcasts & logs via Resend (`/event/admin/emails`).
- **Participant Portal (`/login` → `/portal`):** QR entry pass with multi-day attendance status, announcements, downloadable resources, issued certificates, and feedback submission.

### Vision Arena (`arena.visioncse.in`)
- Coding contests, Monaco editor workspace, MCQ assessments, leaderboards, and admin management powered by `backend/` (see [backend/README.md](backend/README.md)).

### Recruitment (`/recruitment`)
- Controlled by `RECRUITMENT_OPEN` in `frontend/src/config/siteConfig.ts`.
- Displays the selection process timeline when closed, live application form (`/recruitment/form`), and admin dashboard (`/recruitment/admin`) backed by Supabase.
- Successful applications receive a confirmation email through the `send-recruitment-confirmation` Supabase Edge Function. Configure the Supabase function secrets `RESEND_API_KEY` and `RESEND_FROM_EMAIL` with a Resend-verified sender, then deploy with `supabase functions deploy send-recruitment-confirmation --no-verify-jwt`.

---

## Local Development

### 1. Frontend (`frontend/`)

From the repository root:

```bash
npm install
npm run dev
```

Starts Vite on port `5175`.

- **Mock Mode (MSW):** Enabled by default during `npm run dev` (registered via `frontend/public/mockServiceWorker.js`). Dev-only mock logins:
  - Admin: `admin1@visioncse.in` / `AdminOne@2026`
  - Moderator: `mod1@visioncse.in` / `ModOne@2026`
  - Participant: `student@visioncse.in` / `Student@2026`
- **Live Events Backend:** Create `frontend/.env.local` (git-ignored) and set:
  ```env
  VITE_USE_MOCKS=false
  VITE_API_BASE_URL=http://localhost:8000
  ```
  Production builds do not enable MSW mocks.

### 2. Events Backend (`events-backend/`)

See full details in [events-backend/README.md](events-backend/README.md).

```powershell
cd events-backend
cp .env.example .env
.\.venv\Scripts\python.exe scripts/init_local_db.py
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

- Swagger UI: `http://localhost:8000/docs`
- Note: For local HTTP testing against a browser, ensure `COOKIE_SECURE=false` and `COOKIE_SAMESITE=lax` in your local `.env`.

### 3. Arena Backend (`backend/`)

Requires Node.js 22+ and Docker. See [backend/README.md](backend/README.md) for the full setup:

```bash
cd backend
npm install
cp .env.example .env
docker compose up -d
npm run db:migrate
npm run dev
```

---

## Build & Test

```bash
# Frontend type-check, production build & lint
npm run build
npm run lint

# Events backend test suite (pytest)
cd events-backend
.\.venv\Scripts\pytest.exe -q
```

For Arena backend tests (`vitest`), see [backend/README.md](backend/README.md).

---

## Deployment

- **Frontend:** Deployed via Cloudflare (`wrangler.jsonc`) / Vercel (`vercel.json`). Build command: `npm run build`, output: `frontend/dist`.
- **Arena Subdomain:** Hostname-based routing automatically mounts Arena at `/` when served from `arena.visioncse.in` (or `arena.localhost`).
- **Events Backend:** See [events-backend/HOSTING.md](events-backend/HOSTING.md). Schema migrations run automatically on startup via `ensure_schema_migrations()`.
- **Arena Backend:** See [backend/RUNBOOK.md](backend/RUNBOOK.md).

> Never commit `.env` files, database dumps (`events.db`), JWT secrets, DB credentials, or API keys.

---

## Git Workflow

- `main` — Stable, production-ready branch.
- `developer/feature-name` — Feature branches (e.g. `harsh/arena`, `namish/recruitment`, `ankur/home`).
- Keep changes scoped to the assigned module under `frontend/src/features/` or the corresponding backend directory.
- Pull the latest `main` before starting new work and open a Pull Request for review before merging.
