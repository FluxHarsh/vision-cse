# Arena backend (`backend/`)

Node.js + Express + TypeScript API for `/arena` (coding contests and MCQ assessments).
API prefix: `/api/v1/arena`.

## Run locally

Requires Node 22+ and Docker.

```bash
cd backend
npm install
cp .env.example .env          # edit if needed; .env is git-ignored
docker compose up -d          # local Postgres (5433) + Redis (6380)
docker compose ps             # both should say "healthy"
npm run dev                   # auto-reloads on change
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run `src/server.ts` with auto-reload, loading `.env` |
| `npm run typecheck` | Type-check only, no output files |
| `npm run lint` | ESLint |
| `npm test` | Run all tests once (Vitest + supertest) |
| `npm run test:watch` | Re-run tests on every change |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled build (`dist/server.js`) |

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/v1/arena/health` | Liveness check: `{ "status": "ok" }` |

Every error uses one shape: `{ "error": { "code", "message", "requestId", "details?" } }`.
Every response carries an `X-Request-Id` header that also appears in the server logs.

## Layout

```text
src/
  config/env.ts        validated environment config (fails fast)
  lib/                 logger, AppError
  middleware/          requestId, requestLogger, notFound, errorHandler
  modules/<feature>/   one folder per feature (routes now; controller/service/schema as they grow)
  types/               TypeScript declarations
  app.ts               builds the Express app (no listening; tests import this)
  routes.ts            mounts every module under /api/v1/arena
  server.ts            starts the server, handles shutdown
```

Plan and task list: see `plan.md`.
