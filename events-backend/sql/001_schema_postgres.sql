-- Vision CSE Events Backend — PostgreSQL Schema

CREATE TABLE IF NOT EXISTS staff_users (
    id            VARCHAR(36) PRIMARY KEY,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,              -- Argon2id hash ONLY (never plaintext)
    role          VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'moderator')),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_staff_users_email ON staff_users (email);
CREATE INDEX IF NOT EXISTS ix_staff_users_role ON staff_users (role);

CREATE TABLE IF NOT EXISTS users (
    id                   VARCHAR(36) PRIMARY KEY,
    full_name            VARCHAR(120) NOT NULL,
    email                VARCHAR(255) NOT NULL UNIQUE,
    password_hash        TEXT NOT NULL,       -- Argon2id hash ONLY (never plaintext)
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id                 VARCHAR(36) PRIMARY KEY,
    subject_id         VARCHAR(36) NOT NULL,
    realm              VARCHAR(20) NOT NULL CHECK (realm IN ('admin', 'moderator', 'user')),
    access_jti         VARCHAR(64) NOT NULL UNIQUE,
    refresh_token_hash VARCHAR(128) NOT NULL UNIQUE,
    ip_address         VARCHAR(64),
    user_agent         VARCHAR(512),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at         TIMESTAMPTZ NOT NULL,
    revoked_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_auth_sessions_subject_realm ON auth_sessions (subject_id, realm);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_jti ON auth_sessions (access_jti);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_refresh_hash ON auth_sessions (refresh_token_hash);

CREATE TABLE IF NOT EXISTS events (
    id                     VARCHAR(36) PRIMARY KEY,
    title                  VARCHAR(200) NOT NULL,
    summary                VARCHAR(400) NOT NULL DEFAULT '',
    description            TEXT NOT NULL DEFAULT '',
    banner_filename        VARCHAR(255),
    venue                  VARCHAR(200) NOT NULL DEFAULT '',
    event_date             VARCHAR(40) NOT NULL DEFAULT '',
    event_time             VARCHAR(80) NOT NULL DEFAULT '',
    reg_open_at            VARCHAR(40) NOT NULL DEFAULT '',
    reg_close_at           VARCHAR(40) NOT NULL DEFAULT '',
    max_capacity           INTEGER NOT NULL DEFAULT 100 CHECK (max_capacity >= 0),
    is_paid                BOOLEAN NOT NULL DEFAULT FALSE,
    fee_inr                INTEGER NOT NULL DEFAULT 0 CHECK (fee_inr >= 0),
    registration_mode      VARCHAR(20) NOT NULL DEFAULT 'individual' CHECK (registration_mode IN ('individual', 'team')),
    max_team_size          INTEGER NOT NULL DEFAULT 1,
    upi_id                 VARCHAR(120) NOT NULL DEFAULT '',
    upi_qr_filename        VARCHAR(255),
    coordinators           JSONB NOT NULL DEFAULT '[]'::jsonb,
    custom_fields          JSONB NOT NULL DEFAULT '[]'::jsonb,
    status                 VARCHAR(24) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'open', 'closing_soon', 'closed', 'archived')),
    is_active              BOOLEAN NOT NULL DEFAULT FALSE,
    is_published           BOOLEAN NOT NULL DEFAULT TRUE,
    is_archived            BOOLEAN NOT NULL DEFAULT FALSE,
    registrations_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
    allow_cancellation     BOOLEAN NOT NULL DEFAULT TRUE,
    allow_payment_resubmit BOOLEAN NOT NULL DEFAULT TRUE,
    created_by             VARCHAR(36),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce single active event at a time in PostgreSQL
CREATE UNIQUE INDEX IF NOT EXISTS uq_events_single_active ON events (is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS ix_events_archived ON events (is_archived);

-- Simplified Work Teams (1 leader per team + members + assigned tasks; no progress/spons/team permissions)
CREATE TABLE IF NOT EXISTS event_teams (
    id               VARCHAR(36) PRIMARY KEY,
    event_id         VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name             VARCHAR(120) NOT NULL,
    work_description TEXT NOT NULL DEFAULT '',
    leader_id        VARCHAR(36) NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_event_teams_event_id ON event_teams (event_id);
CREATE INDEX IF NOT EXISTS ix_event_teams_leader_id ON event_teams (leader_id);

CREATE TABLE IF NOT EXISTS event_team_members (
    id            VARCHAR(36) PRIMARY KEY,
    team_id       VARCHAR(36) NOT NULL REFERENCES event_teams(id) ON DELETE CASCADE,
    staff_user_id VARCHAR(36) NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
    CONSTRAINT uq_team_member UNIQUE (team_id, staff_user_id)
);

CREATE INDEX IF NOT EXISTS ix_event_team_members_team_id ON event_team_members (team_id);
CREATE INDEX IF NOT EXISTS ix_event_team_members_staff_id ON event_team_members (staff_user_id);

CREATE TABLE IF NOT EXISTS team_tasks (
    id           VARCHAR(36) PRIMARY KEY,
    team_id      VARCHAR(36) NOT NULL REFERENCES event_teams(id) ON DELETE CASCADE,
    title        VARCHAR(200) NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    assigned_by  VARCHAR(36),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_team_tasks_team_id ON team_tasks (team_id);
