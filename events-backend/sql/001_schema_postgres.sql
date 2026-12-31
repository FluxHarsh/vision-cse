-- Vision CSE Events Backend — PostgreSQL Schema

CREATE TABLE IF NOT EXISTS staff_users (
    id            VARCHAR(36) PRIMARY KEY,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,              -- Argon2id hash ONLY (never plaintext)
    role          VARCHAR(20) NOT NULL CHECK (role IN ('superadmin', 'admin', 'moderator')),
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
    is_paid                   BOOLEAN NOT NULL DEFAULT FALSE,
    fee_inr                   INTEGER NOT NULL DEFAULT 0 CHECK (fee_inr >= 0),
    team_registration_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    team_fee_inr              INTEGER NOT NULL DEFAULT 0 CHECK (team_fee_inr >= 0),
    free_for_manit            BOOLEAN NOT NULL DEFAULT TRUE,
    registration_mode         VARCHAR(20) NOT NULL DEFAULT 'individual' CHECK (registration_mode IN ('individual', 'team')),
    max_team_size          INTEGER NOT NULL DEFAULT 1,
    upi_id                 VARCHAR(120) NOT NULL DEFAULT '',
    upi_qr_filename        VARCHAR(255),
    registration_tiers     JSONB NOT NULL DEFAULT '[]'::jsonb,
    coordinators           JSONB NOT NULL DEFAULT '[]'::jsonb,
    custom_fields          JSONB NOT NULL DEFAULT '[]'::jsonb,
    status                 VARCHAR(24) NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'open', 'closing_soon', 'closed', 'archived')),
    is_active              BOOLEAN NOT NULL DEFAULT FALSE,
    is_published           BOOLEAN NOT NULL DEFAULT TRUE,
    is_archived            BOOLEAN NOT NULL DEFAULT FALSE,
    registrations_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
    allow_cancellation     BOOLEAN NOT NULL DEFAULT TRUE,
    allow_payment_resubmit BOOLEAN NOT NULL DEFAULT TRUE,
    feedback_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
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

-- Discount Codes / Coupons (Admin-only management)
CREATE TABLE IF NOT EXISTS coupons (
    id               VARCHAR(36) PRIMARY KEY,
    event_id         VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    code             VARCHAR(40) NOT NULL,
    discount_type    VARCHAR(20) NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
    discount_value   INTEGER NOT NULL CHECK (discount_value > 0),
    max_discount_inr INTEGER NOT NULL DEFAULT 0,
    usage_limit      INTEGER NOT NULL DEFAULT 50 CHECK (usage_limit >= 1),
    used_count       INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    valid_from       VARCHAR(40) NOT NULL DEFAULT '',
    valid_until      VARCHAR(40) NOT NULL DEFAULT '',
    rule_note         VARCHAR(255) NOT NULL DEFAULT '',
    tier_key          VARCHAR(40),
    qr_filename       VARCHAR(255),
    tier_qr_filenames JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    created_by       VARCHAR(36),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_coupon_event_code UNIQUE (event_id, code)
);

CREATE INDEX IF NOT EXISTS ix_coupons_event_id ON coupons (event_id);

-- Event Registrations
CREATE TABLE IF NOT EXISTS registrations (
    id                  VARCHAR(36) PRIMARY KEY,
    registration_code   VARCHAR(32) NOT NULL UNIQUE,
    event_id            VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id             VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    full_name           VARCHAR(120) NOT NULL,
    email               VARCHAR(255) NOT NULL,
    phone               VARCHAR(30) NOT NULL DEFAULT '',
    participant_type    VARCHAR(16) NOT NULL DEFAULT 'outside' CHECK (participant_type IN ('manit', 'outside')),
    scholar_number      VARCHAR(32),
    is_manit_verified   BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at   TIMESTAMPTZ,
    registration_mode   VARCHAR(20) NOT NULL DEFAULT 'individual',
    tier_key            VARCHAR(40),
    team_size           INTEGER NOT NULL DEFAULT 1,
    team_name           VARCHAR(120),
    team_members        JSONB NOT NULL DEFAULT '[]'::jsonb,
    custom_answers      JSONB NOT NULL DEFAULT '{}'::jsonb,
    coupon_id           VARCHAR(36) REFERENCES coupons(id) ON DELETE SET NULL,
    coupon_code         VARCHAR(40),
    base_amount_inr     INTEGER NOT NULL DEFAULT 0,
    discount_amount_inr INTEGER NOT NULL DEFAULT 0,
    final_amount_inr    INTEGER NOT NULL DEFAULT 0 CHECK (final_amount_inr >= 0),
    status              VARCHAR(24) NOT NULL DEFAULT 'under_review' CHECK (status IN ('under_review', 'confirmed', 'rejected', 'cancelled')),
    qr_token            VARCHAR(64) NOT NULL UNIQUE,
    confirmed_at        TIMESTAMPTZ,
    cancelled_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_registration_event_email UNIQUE (event_id, email)
);

CREATE INDEX IF NOT EXISTS ix_registrations_event_id ON registrations (event_id);
CREATE INDEX IF NOT EXISTS ix_registrations_status ON registrations (status);
CREATE INDEX IF NOT EXISTS ix_registrations_participant_type ON registrations (participant_type);
CREATE INDEX IF NOT EXISTS ix_registrations_scholar_number ON registrations (scholar_number);

-- Idempotent ALTER statements for existing PostgreSQL deployments
ALTER TABLE events ADD COLUMN IF NOT EXISTS free_for_manit BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS team_registration_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS team_fee_inr INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS feedback_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS participant_type VARCHAR(16) NOT NULL DEFAULT 'outside';
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS scholar_number VARCHAR(32);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS is_manit_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

-- MANIT Student Email Verification Challenges (@stu.manit.ac.in OTP + magic link)
CREATE TABLE IF NOT EXISTS manit_email_verifications (
    id               VARCHAR(36) PRIMARY KEY,
    event_id         VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    scholar_number   VARCHAR(32) NOT NULL,
    email            VARCHAR(255) NOT NULL,
    otp_hash         VARCHAR(128) NOT NULL,
    link_token_hash  VARCHAR(128) NOT NULL UNIQUE,
    proof_token_hash VARCHAR(128) UNIQUE,
    attempts         INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts     INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
    expires_at       TIMESTAMPTZ NOT NULL,
    verified_at      TIMESTAMPTZ,
    proof_expires_at TIMESTAMPTZ,
    consumed_at      TIMESTAMPTZ,
    ip_address       VARCHAR(64),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_manit_verif_event_id ON manit_email_verifications (event_id);
CREATE INDEX IF NOT EXISTS ix_manit_verif_email ON manit_email_verifications (email);
CREATE INDEX IF NOT EXISTS ix_manit_verif_scholar ON manit_email_verifications (scholar_number);

-- Payment Submissions (Screenshot ONLY — NO UTR)
CREATE TABLE IF NOT EXISTS payment_submissions (
    id                  VARCHAR(36) PRIMARY KEY,
    registration_id     VARCHAR(36) NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
    event_id            VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    amount_inr          INTEGER NOT NULL CHECK (amount_inr >= 0),
    screenshot_filename VARCHAR(255) NOT NULL,
    original_filename   VARCHAR(255) NOT NULL DEFAULT '',
    attempt_number      INTEGER NOT NULL DEFAULT 1,
    status              VARCHAR(20) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected')),
    rejection_reason    TEXT NOT NULL DEFAULT '',
    verified_by_id      VARCHAR(36),
    verified_by_name    VARCHAR(120),
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_payment_submissions_event_id ON payment_submissions (event_id);
CREATE INDEX IF NOT EXISTS ix_payment_submissions_status ON payment_submissions (status);

-- Email delivery audit log (NEVER stores plaintext passwords)
CREATE TABLE IF NOT EXISTS email_logs (
    id              VARCHAR(36) PRIMARY KEY,
    event_id        VARCHAR(36),
    recipient_email VARCHAR(255) NOT NULL,
    email_type      VARCHAR(64) NOT NULL,
    subject         VARCHAR(255) NOT NULL,
    delivery_mode   VARCHAR(24) NOT NULL DEFAULT 'console_dev',
    error_message   TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Attendance Records (strict duplicate prevention per event + registration)
CREATE TABLE IF NOT EXISTS attendance_records (
    id              VARCHAR(36) PRIMARY KEY,
    event_id        VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id VARCHAR(36) NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
    method          VARCHAR(16) NOT NULL DEFAULT 'qr' CHECK (method IN ('qr', 'manual')),
    marked_by_id    VARCHAR(36),
    marked_by_name  VARCHAR(120) NOT NULL DEFAULT 'Staff',
    marked_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_attendance_event_reg UNIQUE (event_id, registration_id)
);

CREATE INDEX IF NOT EXISTS ix_attendance_event_id ON attendance_records (event_id);

-- Certificate Templates (Canva PNG/JPG/WEBP or PDF rendered to preview PNG; NAME ONLY)
CREATE TABLE IF NOT EXISTS certificate_templates (
    id                   VARCHAR(36) PRIMARY KEY,
    event_id             VARCHAR(36) NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    original_filename    VARCHAR(255) NOT NULL,
    preview_png_filename VARCHAR(255) NOT NULL,
    image_width          INTEGER NOT NULL DEFAULT 1920,
    image_height         INTEGER NOT NULL DEFAULT 1080,
    layout_json          JSONB NOT NULL DEFAULT '{}'::jsonb,
    uploaded_by_id       VARCHAR(36),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Issued Certificates (PDF contains ONLY Canva design + participant name)
CREATE TABLE IF NOT EXISTS certificates (
    id                VARCHAR(36) PRIMARY KEY,
    event_id          VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id   VARCHAR(36) NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
    user_id           VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    participant_name  VARCHAR(160) NOT NULL,
    participant_email VARCHAR(255) NOT NULL,
    pdf_filename      VARCHAR(255) NOT NULL,
    issued_by_id      VARCHAR(36),
    issued_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_cert_event_reg UNIQUE (event_id, registration_id)
);

CREATE INDEX IF NOT EXISTS ix_certificates_event_id ON certificates (event_id);
CREATE INDEX IF NOT EXISTS ix_certificates_email ON certificates (participant_email);

-- Event Resources (private uploaded files & validated external links)
CREATE TABLE IF NOT EXISTS event_resources (
    id                VARCHAR(36) PRIMARY KEY,
    event_id          VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title             VARCHAR(200) NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    category          VARCHAR(60) NOT NULL DEFAULT 'Documents',
    resource_kind     VARCHAR(16) NOT NULL CHECK (resource_kind IN ('file', 'link')),
    stored_filename   VARCHAR(255),
    original_filename VARCHAR(255),
    file_size_bytes   INTEGER NOT NULL DEFAULT 0,
    external_url      VARCHAR(1000),
    confirmed_only    BOOLEAN NOT NULL DEFAULT TRUE,
    available_from    VARCHAR(40) NOT NULL DEFAULT '',
    available_until   VARCHAR(40) NOT NULL DEFAULT '',
    created_by_id     VARCHAR(36),
    created_by_name   VARCHAR(120) NOT NULL DEFAULT 'Staff',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_event_resources_event_id ON event_resources (event_id);

-- Event Feedback (structurally unlinkable anonymous mode + separate duplicate lock)
CREATE TABLE IF NOT EXISTS feedback_responses (
    id                  VARCHAR(36) PRIMARY KEY,
    event_id            VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    is_anonymous        BOOLEAN NOT NULL DEFAULT TRUE,
    participant_name    VARCHAR(120),
    overall_rating      INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
    speaker_rating      INTEGER NOT NULL CHECK (speaker_rating BETWEEN 1 AND 5),
    content_rating      INTEGER NOT NULL CHECK (content_rating BETWEEN 1 AND 5),
    organization_rating INTEGER NOT NULL CHECK (organization_rating BETWEEN 1 AND 5),
    comments            TEXT NOT NULL DEFAULT '',
    submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_feedback_responses_event_id ON feedback_responses (event_id);

CREATE TABLE IF NOT EXISTS feedback_submission_locks (
    id              VARCHAR(36) PRIMARY KEY,
    event_id        VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id VARCHAR(36) NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_fb_lock_event_reg UNIQUE (event_id, registration_id)
);

-- Event Gallery (photos, uploaded videos & external video links)
CREATE TABLE IF NOT EXISTS gallery_items (
    id                VARCHAR(36) PRIMARY KEY,
    event_id          VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    album             VARCHAR(120) NOT NULL DEFAULT 'General',
    media_type        VARCHAR(20) NOT NULL CHECK (media_type IN ('photo', 'video_upload', 'video_link')),
    stored_filename   VARCHAR(255),
    original_filename VARCHAR(255),
    external_url      VARCHAR(1000),
    caption           VARCHAR(400) NOT NULL DEFAULT '',
    is_published      BOOLEAN NOT NULL DEFAULT FALSE,
    created_by_id     VARCHAR(36),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_gallery_items_event_id ON gallery_items (event_id);
CREATE INDEX IF NOT EXISTS ix_gallery_items_published ON gallery_items (is_published);

-- Password Reset Tokens (single-use, expiring, SHA-256 hashed)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         VARCHAR(36) PRIMARY KEY,
    user_id    VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_pw_reset_user_id ON password_reset_tokens (user_id);

-- Event Announcements (public/participant feed + optional email broadcast)
CREATE TABLE IF NOT EXISTS event_announcements (
    id              VARCHAR(36) PRIMARY KEY,
    event_id        VARCHAR(36) NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title           VARCHAR(180) NOT NULL,
    body            TEXT NOT NULL,
    audience        VARCHAR(20) NOT NULL DEFAULT 'confirmed' CHECK (audience IN ('all', 'confirmed', 'pending', 'attended')),
    is_published    BOOLEAN NOT NULL DEFAULT TRUE,
    emailed_count   INTEGER NOT NULL DEFAULT 0,
    created_by_id   VARCHAR(36),
    created_by_name VARCHAR(120) NOT NULL DEFAULT 'Admin',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_event_announcements_event_id ON event_announcements (event_id);
CREATE INDEX IF NOT EXISTS ix_event_announcements_published ON event_announcements (is_published);
