# Arena backend (`backend/`)

Node.js + Express + TypeScript API for `/arena` (coding contests and MCQ assessments).
API prefix: `/api/v1/arena`.

## Run locally (first time)

Requires Node 22+ and Docker.

```bash
cd backend
npm install                   # also runs `prisma generate` (creates src/generated, git-ignored)
cp .env.example .env          # edit if needed; .env is git-ignored
docker compose up -d          # local Postgres (5433) + Redis (6380); wait until "healthy"
npm run db:migrate            # applies migrations to the "arena" database
npm run db:create-test        # creates the separate "arena_test" database (once)
npm test                      # applies migrations to arena_test and runs all tests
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
| `npm test` | All tests once. Needs Docker Postgres running and `npm run db:create-test` done |
| `npm run test:watch` | Re-run tests on every change |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled build (`dist/server.js`) |
| `npm run db:migrate` | `prisma migrate dev`: create/apply migrations (development only) |
| `npm run db:deploy` | `prisma migrate deploy`: apply existing migrations (production/CI) |
| `npm run db:status` | Show which migrations are applied |
| `npm run db:generate` | Regenerate the Prisma client after editing `schema.prisma` |
| `npm run db:create-test` | Create the `arena_test` database in the Docker Postgres |
| `npm run admin:create -- <email> [ADMIN\|DEVELOPER]` | Create or promote an admin account |

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/v1/arena/health` | Liveness: the process is up. Never touches the database |
| GET | `/api/v1/arena/ready` | Readiness: 200 if the database answers, else 503 |
| POST | `/api/v1/arena/auth/google` | Log in with a Google ID token `{ "credential": "..." }`; sets the `arena_session` cookie |
| POST | `/api/v1/arena/auth/logout` | Revoke the session and clear the cookie (always 204) |
| GET | `/api/v1/arena/auth/me` | The logged-in user, or 401 |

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
  lib/                 logger, prisma client, AppError, validation helper, timeout helper
  middleware/          requestId, requestLogger, notFound, errorHandler, auth (requireAuth/requireRole), trustedOrigin, rateLimit
  scripts/             one-off admin scripts (create-admin)
  test/                shared test helpers (test database guard)
  modules/<feature>/   one folder per feature (routes now; controller/service/schema as they grow)
  types/               TypeScript declarations
  app.ts               builds the Express app (no listening; tests import this)
  routes.ts            mounts every module under /api/v1/arena
  server.ts            starts the server, handles shutdown
```

Plan and task list: see `plan.md`.
