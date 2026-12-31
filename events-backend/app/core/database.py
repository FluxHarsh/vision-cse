from collections.abc import Generator
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.core.config import settings


def normalize_database_url(raw_url: str) -> str:
    """Normalize hosting PostgreSQL URLs to SQLAlchemy's psycopg v3 driver."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = normalize_database_url(settings.database_url)
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine_kwargs: dict = {
    "pool_pre_ping": True,
    "future": True,
}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(DATABASE_URL, **engine_kwargs)

# Enforce foreign keys in SQLite so behavior matches PostgreSQL
if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def ensure_schema_migrations(target_engine=None) -> None:
    """Safely add newly introduced columns to existing local/prod tables."""
    eng = target_engine or engine
    is_sqlite = str(eng.url).startswith("sqlite")
    ts_type = "DATETIME" if is_sqlite else "TIMESTAMPTZ"
    bool_true = "1" if is_sqlite else "TRUE"
    bool_false = "0" if is_sqlite else "FALSE"

    json_type = "JSON" if is_sqlite else "JSONB"
    additions: dict[str, list[tuple[str, str]]] = {
        "events": [
            ("free_for_manit", f"BOOLEAN NOT NULL DEFAULT {bool_true}"),
            ("manit_is_paid", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("manit_fee_inr", "INTEGER NOT NULL DEFAULT 0"),
            ("manit_upi_id", "VARCHAR(120) NOT NULL DEFAULT ''"),
            ("manit_upi_qr_filename", "VARCHAR(255)"),
            ("team_registration_enabled", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("team_fee_inr", "INTEGER NOT NULL DEFAULT 0"),
            ("feedback_enabled", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("registration_tiers", f"{json_type} NOT NULL DEFAULT '[]'"),
            ("manit_capacity", "INTEGER NOT NULL DEFAULT 0"),
            ("outside_capacity", "INTEGER NOT NULL DEFAULT 0"),
        ],
        "coupons": [
            ("tier_key", "VARCHAR(40)"),
            ("qr_filename", "VARCHAR(255)"),
            ("tier_qr_filenames", f"{json_type} NOT NULL DEFAULT '{{}}'"),
        ],
        "registrations": [
            ("participant_type", "VARCHAR(16) NOT NULL DEFAULT 'outside'"),
            ("scholar_number", "VARCHAR(32)"),
            ("is_manit_verified", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("email_verified_at", f"{ts_type}"),
            ("tier_key", "VARCHAR(40)"),
            ("team_size", "INTEGER NOT NULL DEFAULT 1"),
        ],
        "attendance_records": [
            ("attendance_date", "VARCHAR(10) NOT NULL DEFAULT ''"),
        ],
    }

    insp = inspect(eng)
    existing_tables = set(insp.get_table_names())
    with eng.begin() as conn:
        for table, cols in additions.items():
            if table not in existing_tables:
                continue
            existing_cols = {c["name"] for c in insp.get_columns(table)}
            for col_name, col_ddl in cols:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_ddl}"))

        # Backfill attendance_records.attendance_date (IST YYYY-MM-DD) & migrate unique constraint
        if "attendance_records" in existing_tables:
            if is_sqlite:
                conn.execute(
                    text(
                        """
                        UPDATE attendance_records
                        SET attendance_date = date(marked_at, '+330 minutes')
                        WHERE attendance_date IS NULL OR attendance_date = ''
                        """
                    )
                )
                uqs = insp.get_unique_constraints("attendance_records")
                has_new_uq = any(
                    set(uq.get("column_names") or []) == {"event_id", "registration_id", "attendance_date"}
                    for uq in uqs
                )
                has_old_uq = any(
                    set(uq.get("column_names") or []) == {"event_id", "registration_id"}
                    for uq in uqs
                )
                if has_old_uq and not has_new_uq:
                    conn.execute(
                        text(
                            """
                            CREATE TABLE attendance_records_new (
                                id VARCHAR(36) NOT NULL PRIMARY KEY,
                                event_id VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                                registration_id VARCHAR(36) NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
                                attendance_date VARCHAR(10) NOT NULL,
                                method VARCHAR(16) NOT NULL DEFAULT 'qr',
                                marked_by_id VARCHAR(36),
                                marked_by_name VARCHAR(120) NOT NULL DEFAULT 'Staff',
                                marked_at DATETIME NOT NULL,
                                CONSTRAINT uq_attendance_event_reg_date UNIQUE (event_id, registration_id, attendance_date),
                                CONSTRAINT ck_attendance_method CHECK (method IN ('qr', 'manual'))
                            )
                            """
                        )
                    )
                    conn.execute(
                        text(
                            """
                            INSERT INTO attendance_records_new
                              (id, event_id, registration_id, attendance_date, method, marked_by_id, marked_by_name, marked_at)
                            SELECT
                              id, event_id, registration_id,
                              COALESCE(NULLIF(attendance_date, ''), date(marked_at, '+330 minutes')),
                              method, marked_by_id, marked_by_name, marked_at
                            FROM attendance_records
                            """
                        )
                    )
                    conn.execute(text("DROP TABLE attendance_records"))
                    conn.execute(text("ALTER TABLE attendance_records_new RENAME TO attendance_records"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_attendance_records_event_id ON attendance_records (event_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_attendance_records_registration_id ON attendance_records (registration_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_attendance_records_attendance_date ON attendance_records (attendance_date)"))
                else:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_attendance_records_attendance_date ON attendance_records (attendance_date)"))
            else:
                conn.execute(
                    text(
                        """
                        UPDATE attendance_records
                        SET attendance_date = to_char(marked_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
                        WHERE attendance_date IS NULL OR attendance_date = ''
                        """
                    )
                )
                conn.execute(
                    text("CREATE INDEX IF NOT EXISTS ix_attendance_records_attendance_date ON attendance_records (attendance_date)")
                )
                conn.execute(
                    text(
                        """
                        DO $$
                        BEGIN
                          IF EXISTS (
                            SELECT 1 FROM pg_constraint
                            WHERE conrelid = 'attendance_records'::regclass
                              AND conname = 'uq_attendance_event_reg'
                          ) THEN
                            ALTER TABLE attendance_records DROP CONSTRAINT uq_attendance_event_reg;
                          END IF;
                          IF NOT EXISTS (
                            SELECT 1 FROM pg_constraint
                            WHERE conrelid = 'attendance_records'::regclass
                              AND conname = 'uq_attendance_event_reg_date'
                          ) THEN
                            ALTER TABLE attendance_records
                              ADD CONSTRAINT uq_attendance_event_reg_date
                              UNIQUE (event_id, registration_id, attendance_date);
                          END IF;
                        END $$;
                        """
                    )
                )

        # Expand staff_users.role CHECK constraint on PostgreSQL to include 'superadmin'
        if not is_sqlite and "staff_users" in existing_tables:
            conn.execute(
                text(
                    """
                    DO $$
                    DECLARE cname TEXT;
                    BEGIN
                      FOR cname IN
                        SELECT conname FROM pg_constraint
                        WHERE conrelid = 'staff_users'::regclass
                          AND contype = 'c'
                          AND pg_get_constraintdef(oid) LIKE '%role%'
                      LOOP
                        EXECUTE format('ALTER TABLE staff_users DROP CONSTRAINT %I', cname);
                      END LOOP;
                      ALTER TABLE staff_users
                        ADD CONSTRAINT ck_staff_users_role
                        CHECK (role IN ('superadmin', 'admin', 'moderator'));
                    END $$;
                    """
                )
            )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
