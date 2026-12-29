-- Xender NEO PostgreSQL Schema (Metadata only — ZERO file bytes stored)

CREATE TABLE IF NOT EXISTS devices (
    device_id       VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(64) NOT NULL,
    device_type     VARCHAR(16) NOT NULL DEFAULT 'browser',
    platform        VARCHAR(64) NOT NULL DEFAULT 'Browser',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pairing_sessions (
    code                VARCHAR(6) PRIMARY KEY,
    sender_device_id    VARCHAR(64) NOT NULL,
    receiver_device_id  VARCHAR(64),
    mode                VARCHAR(16) NOT NULL DEFAULT 'send',
    state               VARCHAR(16) NOT NULL DEFAULT 'waiting',
    file_count          INTEGER NOT NULL DEFAULT 0,
    total_size_bytes    BIGINT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at          TIMESTAMPTZ NOT NULL,
    closed_at           TIMESTAMPTZ,
    closed_reason       VARCHAR(32)
);

CREATE INDEX IF NOT EXISTS idx_pairing_sessions_state_expires
    ON pairing_sessions (state, expires_at);

CREATE TABLE IF NOT EXISTS session_files (
    id              VARCHAR(64) PRIMARY KEY,
    session_code    VARCHAR(6) NOT NULL REFERENCES pairing_sessions(code) ON DELETE CASCADE,
    name            VARCHAR(200) NOT NULL,
    relative_path   VARCHAR(300) NOT NULL,
    size_bytes      BIGINT NOT NULL,
    mime_type       VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
    sha256          VARCHAR(64) NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_session_files_session_code
    ON session_files (session_code);

CREATE TABLE IF NOT EXISTS transfer_logs (
    id                  VARCHAR(80) PRIMARY KEY,
    session_code        VARCHAR(6),
    file_id             VARCHAR(64),
    file_name           VARCHAR(200) NOT NULL,
    size_bytes          BIGINT NOT NULL,
    mime_type           VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
    direction           VARCHAR(16) NOT NULL,
    device_id           VARCHAR(64) NOT NULL,
    peer_device_id      VARCHAR(64),
    status              VARCHAR(20) NOT NULL,
    expected_sha256     VARCHAR(64),
    actual_sha256       VARCHAR(64),
    verified            BOOLEAN NOT NULL DEFAULT FALSE,
    duration_sec        DOUBLE PRECISION NOT NULL DEFAULT 0,
    error_message       VARCHAR(255),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transfer_logs_device_updated
    ON transfer_logs (device_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS trusted_devices (
    id                  VARCHAR(140) PRIMARY KEY,
    owner_device_id     VARCHAR(64) NOT NULL,
    trusted_device_id   VARCHAR(64) NOT NULL,
    trusted_name        VARCHAR(64) NOT NULL,
    trusted_type        VARCHAR(16) NOT NULL DEFAULT 'browser',
    trusted_platform    VARCHAR(64) NOT NULL DEFAULT 'Browser',
    trusted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_connected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_owner_trusted UNIQUE (owner_device_id, trusted_device_id)
);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_owner
    ON trusted_devices (owner_device_id);

CREATE TABLE IF NOT EXISTS security_events (
    id              VARCHAR(64) PRIMARY KEY,
    device_id       VARCHAR(64) NOT NULL,
    event_type      VARCHAR(40) NOT NULL,
    title           VARCHAR(160) NOT NULL,
    detail          VARCHAR(400) NOT NULL DEFAULT '',
    severity        VARCHAR(16) NOT NULL DEFAULT 'info',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_device_created
    ON security_events (device_id, created_at DESC);
