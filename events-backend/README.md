# Vision CSE Events Backend (`events-backend/`)

Standalone **FastAPI** backend with **3-realm Role-Based Access Control (Admin, Moderator, User)**, **Argon2id password hashing**, **realm-isolated JWTs**, **HttpOnly cookies**, and **server-side session rotation & revocation**.

## How Auth, Passwords, JWTs, Sessions & Cookies Work

| Layer | Admin Realm | Moderator Realm | User Realm |
| :--- | :--- | :--- | :--- |
| **DB Table** | `staff_users` (`role='admin'`) | `staff_users` (`role='moderator'`) | `users` |
| **Account Creation** | SQL `INSERT` by owner only | SQL `INSERT` by owner only | Created later upon registration approval |
| **Password Hash** | **Argon2id** (`time_cost=2`, `memory_cost=64MB`) | **Argon2id** | **Argon2id** |
| **JWT Signing Secret** | `ADMIN_JWT_SECRET` | `MODERATOR_JWT_SECRET` | `USER_JWT_SECRET` |
| **JWT `aud` Claim** | `vcse-admin` | `vcse-moderator` | `vcse-user` |
| **Access Cookie (15m)** | `vcse_admin_access` (`HttpOnly`, `SameSite=Lax`) | `vcse_mod_access` | `vcse_user_access` |
| **Refresh Cookie (7d)** | `vcse_admin_refresh` (opaque random, rotated) | `vcse_mod_refresh` | `vcse_user_refresh` |
| **Session Store** | `auth_sessions` (`jti`, SHA-256 `refresh_token_hash`, `revoked_at`) | Same | Same |
| **Auth Prefix** | `/api/v1/admin/auth/*` | `/api/v1/moderator/auth/*` | `/api/v1/user/auth/*` |

- **No plaintext passwords or raw refresh tokens** are ever stored in the database.
- **Logout** immediately marks the DB session row `revoked_at = NOW()` AND clears both cookies — replaying a revoked JWT fails with `401`.
- **Refresh rotation** invalidates the old refresh token and issues a fresh access + refresh cookie pair.
- **Brute-force throttle:** 5 failed login attempts per IP+email within 60s returns `429 Too Many Requests`.

## Test Staff Accounts (Inserted via SQL — `sql/002_seed_staff.sql`)

- **Admin 1:** `admin1@visioncse.in` / `AdminOne@2026`
- **Admin 2:** `admin2@visioncse.in` / `AdminTwo@2026`
- **Moderator 1:** `mod1@visioncse.in` / `ModOne@2026`
- **Moderator 2:** `mod2@visioncse.in` / `ModTwo@2026`

*(Events and users tables are intentionally empty.)*

## Insert Your Own Admin / Moderator via SQL

```powershell
.\.venv\Scripts\python.exe scripts/hash_password.py
```
Copy the printed `INSERT INTO staff_users ...` command and run it in PostgreSQL / SQLite.

## Run Locally & Test

```powershell
cd "d:\python\vision cse\vision-cse\events-backend"
.\.venv\Scripts\python.exe scripts/init_local_db.py
.\.venv\Scripts\pytest.exe -v
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
Open Swagger docs at `http://localhost:8000/docs`.
