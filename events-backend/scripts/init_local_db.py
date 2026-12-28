"""Initialize local DB schema, generate sql/002_seed_staff.sql with real Argon2id hashes,
and execute those SQL INSERT commands for 2 Admin + 2 Moderator test accounts.

NOTE: Leaves `events` and `users` tables completely EMPTY.
"""
import sys
import uuid
from pathlib import Path
from sqlalchemy import text

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.core.database import Base, engine, ensure_schema_migrations  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models import AuthSession, Event, ManitEmailVerification, StaffUser, User  # noqa: F401, E402

TEST_STAFF = [
    ("Admin One", "admin1@visioncse.in", "AdminOne@2026", "admin"),
    ("Admin Two", "admin2@visioncse.in", "AdminTwo@2026", "admin"),
    ("Moderator One", "mod1@visioncse.in", "ModOne@2026", "moderator"),
    ("Moderator Two", "mod2@visioncse.in", "ModTwo@2026", "moderator"),
]


def main() -> None:
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)

    lines = [
        "-- Generated SQL INSERT commands for 2 Admin + 2 Moderator test accounts",
        "-- All passwords are hashed with Argon2id (NEVER stored in plaintext).",
        "-- Plaintext test credentials are documented in events-backend/README.md ONLY.",
        "",
    ]
    statements: list[tuple[str, dict]] = []

    for full_name, email, plain_pw, role in TEST_STAFF:
        pw_hash = hash_password(plain_pw)
        uid = str(uuid.uuid4())
        lines.append(
            f"INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)\n"
            f"VALUES ('{uid}', '{full_name}', '{email}', '{pw_hash}', '{role}', TRUE)\n"
            f"ON CONFLICT (email) DO NOTHING;"
        )
        lines.append("")
        statements.append(
            (
                """
                INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active, created_at, updated_at)
                VALUES (:id, :full_name, :email, :password_hash, :role, :is_active, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT (email) DO NOTHING
                """,
                {
                    "id": uid,
                    "full_name": full_name,
                    "email": email,
                    "password_hash": pw_hash,
                    "role": role,
                    "is_active": True,
                },
            )
        )

    sql_file = ROOT / "sql" / "002_seed_staff.sql"
    sql_file.write_text("\n".join(lines), encoding="utf-8")

    with engine.begin() as conn:
        for stmt, params in statements:
            conn.execute(text(stmt), params)

        staff_count = conn.execute(text("SELECT COUNT(*) FROM staff_users")).scalar()
        users_count = conn.execute(text("SELECT COUNT(*) FROM users")).scalar()
        events_count = conn.execute(text("SELECT COUNT(*) FROM events")).scalar()

    print(f"Wrote SQL file: {sql_file}")
    print(f"DB ready -> staff_users: {staff_count}, users: {users_count}, events: {events_count}")


if __name__ == "__main__":
    main()
