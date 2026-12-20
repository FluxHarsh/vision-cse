"""Generate an Argon2id password hash and print a ready-to-run SQL INSERT command.

Usage:
    python scripts/hash_password.py
"""
import getpass
import uuid
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.core.security import hash_password  # noqa: E402


def main() -> None:
    role = input("Role (admin / moderator / user): ").strip().lower()
    if role not in ("admin", "moderator", "user"):
        raise SystemExit("Invalid role. Must be admin, moderator, or user.")
    full_name = input("Full name: ").strip()
    email = input("Email: ").strip().lower()
    password = getpass.getpass("Password (hidden): ")
    if len(password) < 8:
        raise SystemExit("Password must be at least 8 characters.")

    pw_hash = hash_password(password)
    uid = str(uuid.uuid4())
    print("\n--- Argon2id Hash ---")
    print(pw_hash)
    print("\n--- SQL INSERT Command ---")
    if role in ("admin", "moderator"):
        print(
            f"INSERT INTO staff_users (id, full_name, email, password_hash, role, is_active)\n"
            f"VALUES ('{uid}', '{full_name}', '{email}', '{pw_hash}', '{role}', TRUE);"
        )
    else:
        print(
            f"INSERT INTO users (id, full_name, email, password_hash, is_active, must_change_password)\n"
            f"VALUES ('{uid}', '{full_name}', '{email}', '{pw_hash}', TRUE, TRUE);"
        )


if __name__ == "__main__":
    main()
