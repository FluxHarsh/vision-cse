# Hosting Guide — Vision CSE Events Platform

## 1. Backend (`events-backend/`)
- **Runtime:** Python 3.11+ (tested on 3.14)
- **Install:** `pip install -r requirements.txt` (includes `psycopg[binary]` for PostgreSQL)
- **Start command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Database setup (PostgreSQL):**
  1. Create a PostgreSQL database (Neon, Supabase, Render, Railway, or self-hosted).
  2. Run `sql/001_schema_postgres.sql` once against the database.
  3. Generate Argon2id hashes via `python scripts/hash_password.py` and insert your real Admin/Moderator rows into `staff_users` (never use demo passwords in production!).
  4. Set `DATABASE_URL` in your hosting environment. Both `postgres://...` and `postgresql://...` URLs are automatically normalized to `postgresql+psycopg://...`.

### Required Production Environment Variables
```env
ENVIRONMENT=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require

# Generate 3 distinct secrets: python -c "import secrets; print(secrets.token_urlsafe(48))"
ADMIN_JWT_SECRET=<strong-random-secret-1>
MODERATOR_JWT_SECRET=<strong-random-secret-2>
USER_JWT_SECRET=<strong-random-secret-3>

# Cookie security (HTTPS required)
COOKIE_SECURE=true
# Use 'lax' if frontend & API share a domain/site, or 'none' if on different domains
COOKIE_SAMESITE=none

# Exact deployed frontend origin(s), comma-separated
CORS_ORIGINS=https://events.yourdomain.in
FRONTEND_BASE_URL=https://events.yourdomain.in
ENABLE_DOCS=false

# Resend (after verifying your custom domain SPF/DKIM/DMARC records in Resend)
MAIL_PROVIDER=resend
RESEND_API_KEY=re_xxxxxxxxx
MAIL_FROM=Vision CSE Events <event@visioncse.in>
MAIL_NOREPLY_FROM=Vision CSE <noreply@visioncse.in>
MAIL_REPLY_TO=event@visioncse.in
MAIL_TEST_OVERRIDE_TO=
MAIL_DAILY_SOFT_LIMIT=100
```

> **Note on uploads on ephemeral hosts:** Local disk (`uploads/`) resets on container redeploys on free Render/Railway tiers. Mount a persistent disk at `events-backend/uploads` for production banner, QR, screenshot, resource, certificate, and gallery files.

## 2. Frontend (`event/`)
- **Build command:** `npm run build`
- **Output directory:** `dist`
- **SPA fallback:** Route all unknown paths to `index.html` (Vercel/Netlify/Render static site rewrite).
- **Environment variable:**
  - Leave `VITE_API_BASE_URL` empty when frontend and backend share the same origin (or locally with Vite proxy).
  - Set `VITE_API_BASE_URL=https://api.yourdomain.in` when hosted on separate origins.
