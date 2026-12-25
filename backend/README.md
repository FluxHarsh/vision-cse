# Arena backend (`backend/`)

Node.js + Express + TypeScript API for `/arena` (coding contests and MCQ assessments).
API prefix: `/api/v1/arena`.

## Run locally (first time)

Requires Node 22+ and Docker.

```bash
cd backend
npm install                   # also runs `prisma generate` (creates src/generated, git-ignored)
cp .env.example .env          # edit if needed; .env is git-ignored
docker compose up -d          # Postgres (5433), Redis (6380), MinIO (9000/9001); wait until "healthy"
npm run db:migrate            # applies migrations to the "arena" database
npm run db:create-test        # creates the separate "arena_test" database (once)
npm test                      # applies migrations to arena_test, prepares the arena-test bucket, runs all tests
npm run dev                   # auto-reloads on change
```

Create yourself an admin (you must still log in with Google to use it):

```bash
npm run admin:create -- you@example.com            # ADMIN
npm run admin:create -- you@example.com DEVELOPER
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run `src/server.ts` with auto-reload, loading `.env` |
| `npm run typecheck` | Type-check only, no output files |
| `npm run lint` | ESLint |
| `npm test` | All tests once. Needs `docker compose up -d` (Postgres + MinIO) and `npm run db:create-test` done |
| `npm run test:watch` | Re-run tests on every change |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled build (`dist/server.js`) |
| `npm run db:migrate` | `prisma migrate dev`: create/apply migrations (development only) |
| `npm run db:deploy` | `prisma migrate deploy`: apply existing migrations (production/CI) |
| `npm run db:status` | Show which migrations are applied |
| `npm run db:generate` | Regenerate the Prisma client after editing `schema.prisma` |
| `npm run db:create-test` | Create the `arena_test` database in the Docker Postgres |
| `npm run judge0:poc` | Judge0 proof of concept: correctness, limits, sandbox attacks, queue and file-size measurements (needs a Judge0 VM) |
| `npm run admin:create -- <email> [ADMIN\|DEVELOPER]` | Create or promote an admin account |

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/v1/arena/health` | Liveness: the process is up. Never touches the database |
| GET | `/api/v1/arena/ready` | Readiness: 200 if the database answers, else 503 |
| POST | `/api/v1/arena/auth/google` | Log in with a Google ID token `{ "credential": "..." }`; sets the `arena_session` cookie |
| POST | `/api/v1/arena/auth/logout` | Revoke the session and clear the cookie (always 204) |
| GET | `/api/v1/arena/auth/me` | The logged-in user, or 401 |

### Admin: contests (role `ADMIN` required; every route under `/api/v1/arena/admin`)

| Method | Path | Description |
| --- | --- | --- |
| POST | `/admin/contests` | Create a DRAFT contest |
| GET | `/admin/contests?phase=&limit=&offset=` | List. `phase`: draft, upcoming, running, ended, archived |
| GET | `/admin/contests/:id` | Read one |
| PATCH | `/admin/contests/:id` | Edit. Which fields are allowed depends on the contest phase |
| POST | `/admin/contests/:id/publish` | DRAFT to PUBLISHED (start must be in the future) |
| POST | `/admin/contests/:id/unpublish` | Back to DRAFT (only before the start) |
| POST | `/admin/contests/:id/archive` | Archive (only if upcoming or ended) |
| DELETE | `/admin/contests/:id` | Delete (drafts only) |

Times are ISO 8601 **with an offset**, e.g. `2026-12-28T18:00:00+05:30` or `...Z`. A time without an offset is rejected.
A contest's phase (upcoming / running / ended) is computed from the clock, never stored.

### Students: contests (login required, any role)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/time` | Server time (public, never cached). The browser countdown only displays; the server decides everything |
| GET | `/contests?phase=upcoming\|running\|ended&limit=&offset=` | Published contests with phase, countdowns, registration state and `isRegistered` |
| GET | `/contests/:id` | One contest |
| POST / DELETE | `/contests/:id/register` | Register (idempotent) / withdraw (only before the start) |
| GET | `/contests/:id/problems` | Problem summaries: label, title, difficulty, points |
| GET | `/contests/:id/problems/:label` | Full problem with statement, limits and sample inputs/outputs |

Who can read problems: nobody before the contest starts; only registered students while it runs; every logged-in
student after it ends. Drafts and archived contests do not exist for students (404). Hidden test cases never leave the server.
Admins also have `GET /admin/contests/:id/registrations` (participants, paged).

### Admin: problems and test cases

| Method | Path | Description |
| --- | --- | --- |
| POST / GET | `/admin/problems` | Create a DRAFT problem / list (`status`, `q`, `limit`, `offset`) |
| GET / PATCH / DELETE | `/admin/problems/:id` | Read (with test-case summary) / edit / delete (drafts, unused only) |
| POST | `/admin/problems/:id/publish`, `/unpublish`, `/clone` | Lifecycle; clone = editable copy including test data |
| POST | `/admin/problems/:id/test-cases/upload-urls` | Declare files, get one short-lived upload URL per file |
| POST | `/admin/problems/:id/test-cases/confirm` | After uploading, verify the files and mark the cases READY |
| GET | `/admin/problems/:id/test-cases?includeUrls=true` | List metadata (optionally with short-lived download links) |
| PATCH / DELETE | `/admin/problems/:id/test-cases/:caseId` | Change kind, weight, position / delete (also deletes the files) |
| GET / PUT | `/admin/contests/:id/problems` | List / replace the contest's ordered problem list (before the contest starts) |

**How an upload works:** (1) `upload-urls` with the sizes of each file; (2) the browser does an HTTP `PUT` of each
file straight to the returned URL (the file size is part of the signature); (3) `confirm`.
A problem can be published only when it has a statement, at least one sample and one hidden test, and nothing is left unconfirmed.

**Storage setup for production (Cloudflare R2):** create a bucket and an API token with read and write access to it,
then set the `S3_*` variables. Browsers upload directly to the bucket, so the bucket needs a CORS rule:

```json
[{ "AllowedOrigins": ["https://YOUR-FRONTEND-ORIGIN"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
```

State-changing requests (POST/PUT/PATCH/DELETE) must carry an `Origin` header from `CORS_ORIGINS`
(browsers do this automatically). With curl add `-H 'Origin: http://localhost:5173'`.

Every error uses one shape: `{ "error": { "code", "message", "requestId", "details?" } }`.
Every response carries an `X-Request-Id` header that also appears in the server logs.

## Layout

```text
prisma/                schema.prisma + migrations/ (SQL files, committed)
src/
  config/env.ts        validated environment config (fails fast)
  generated/           Prisma client (generated, git-ignored)
  lib/                 logger, prisma client, object storage (S3/R2), AppError, validation helpers
  middleware/          requestId, requestLogger, notFound, errorHandler, auth (requireAuth/requireRole), trustedOrigin, rateLimit
  scripts/             one-off admin scripts (create-admin)
  test/                shared test helpers (test database guard)
  modules/<feature>/   one folder per feature (routes now; controller/service/schema as they grow)
  types/               TypeScript declarations
  app.ts               builds the Express app (no listening; tests import this)
  routes.ts            mounts every module under /api/v1/arena
  server.ts            starts the server, handles shutdown
```

## Judge0 (code execution)

Judge0 runs on a separate Linux VM. The kit, the safety checks and the runbook are in `infra/judge0/README.md`;
`npm run judge0:poc` measures and attacks it and writes `judge0-poc-report.md`.

Plan and task list: see `plan.md`.
