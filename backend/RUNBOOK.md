# Vision CSE Arena Backend — Operations Runbook (Task 18)

## Production Architecture (Oracle Cloud Always Free)
- **VM 1 (App / Data):** Express API + PostgreSQL (`arena` DB) + Redis (`noeviction`, `appendonly`).
- **VM 2 (Judge0):** Dedicated, isolated VM running Judge0 CE sandboxed execution. Expose port `2358` **only on the private VCN subnet** to VM 1 (never public internet).
- **Object Storage:** Oracle Cloud Object Storage (Always Free tier) via its S3-compatible API using Customer Secret Keys.

## Production Environment Checklist
- `NODE_ENV=production`
- `CORS_ORIGINS=https://<your-frontend-domain>` (no trailing slash, no `*`)
- `DATABASE_URL` pointing to dedicated `arena` PostgreSQL database (separate from events DB)
- `DB_POOL_MAX` sized so `(API instances * DB_POOL_MAX)` stays well below Postgres `max_connections`
- `REDIS_URL` pointing to dedicated Arena Redis with `--maxmemory-policy noeviction --appendonly yes`
- `GOOGLE_CLIENT_ID` from club-owned Google Cloud project
- `S3_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`
- `S3_REGION=<region>` (e.g. `ap-mumbai-1`)
- `S3_FORCE_PATH_STYLE=true` (required by Oracle Object Storage S3-compatible API)
- `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (Oracle Customer Secret Key pair)
- `JUDGE0_URL` (VM 2 private VCN IP, e.g. `http://10.0.1.x:2358`), `JUDGE0_AUTH_TOKEN`, `JUDGE0_CALLBACK_BASE_URL` (VM 1 private/public URL reachable by VM 2)
- `JUDGE0_WEBHOOK_SECRET` (random >= 32 bytes)
- `WORKERS_ENABLED=true` (enable on worker/API instance)
- `METRICS_TOKEN` (random >= 32 bytes for Prometheus scraping `GET /api/v1/arena/metrics`)

## Deploy & Migrate
```bash
docker build -t vision-cse-arena-backend ./backend
# Container runs `npx prisma migrate deploy && node dist/server.js` on startup.
```

## Incident Playbooks

### 1. Redis wiped / restarted mid-contest
Postgres (`contest_best_results`) is the source of truth. Rebuild Redis leaderboard for any active contest:
```bash
curl -X POST https://<api>/api/v1/arena/admin/contests/<CONTEST_ID>/leaderboard/rebuild \
  -H "Origin: https://<frontend>" \
  -H "Cookie: arena_session=<ADMIN_COOKIE>"
```

### 2. Stuck submissions (missed Judge0 webhooks)
The reconciler runs automatically every `RECONCILER_INTERVAL_MS` (default 60s) and polls Judge0 for any `RUNNING` submission older than `RECONCILER_STUCK_AFTER_MS` (default 120s). Check queue health at:
`GET /api/v1/arena/admin/dashboard/stats`

### 3. Judge0 outage
- Submissions stay safely in Postgres (`QUEUED`) and BullMQ retries with exponential backoff.
- Once attempts are exhausted, submissions transition to `INFRA_FAILURE` (never counted as a wrong attempt or penalty).
- Confirm Judge0 health via `GET /api/v1/arena/admin/dashboard/stats`.

### 4. Backups & Restore
- Schedule daily `pg_dump -Fc` of the `arena` database to off-host storage.
- Verify restores periodically into a scratch database using `pg_restore --clean --no-owner -d arena_restore <backup.dump>`.

## Security Review Checklist (Task 17)
- [x] Every `/api/v1/arena/admin/*` route protected once via `requireRole("ADMIN")` on `adminRouter`.
- [x] Judge0 webhook mounted outside CSRF origin check and verified with constant-time `JUDGE0_WEBHOOK_SECRET` comparison.
- [x] Hidden test cases and MCQ `isCorrect` flags excluded via allow-list serializers (`toStudentProblem`, `toStudentQuestion`).
- [x] Submission reads enforce ownership (`sub.userId === userId`) to prevent IDOR.
- [x] Integrity events enforce attempt ownership (`attempt.userId === userId`).
- [x] `trust proxy` enabled in production for accurate rate limiting behind reverse proxies.
- [x] Rate limits applied to login, submissions, and integrity event endpoints.
- [x] Non-root Docker user (`USER node`).
