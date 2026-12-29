-- Stage 5: Multi-device sharing rooms and participant metadata (ZERO file bytes stored)

CREATE TABLE IF NOT EXISTS sharing_rooms (
    code                VARCHAR(6) PRIMARY KEY,
    sender_device_id    VARCHAR(64) NOT NULL,
    max_receivers       INTEGER NOT NULL DEFAULT 5,
    allow_late_join     BOOLEAN NOT NULL DEFAULT TRUE,
    file_count          INTEGER NOT NULL DEFAULT 0,
    total_size_bytes    BIGINT NOT NULL DEFAULT 0,
    state               VARCHAR(20) NOT NULL DEFAULT 'open',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at          TIMESTAMPTZ NOT NULL,
    closed_at           TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS transfer_participants (
    id                  VARCHAR(80) PRIMARY KEY,
    room_code           VARCHAR(6) NOT NULL REFERENCES sharing_rooms(code) ON DELETE CASCADE,
    receiver_id         VARCHAR(40) NOT NULL,
    receiver_device_id  VARCHAR(64) NOT NULL,
    receiver_name       VARCHAR(64) NOT NULL,
    receiver_platform   VARCHAR(64) NOT NULL DEFAULT 'Browser',
    status              VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    joined_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transfer_participants_room
    ON transfer_participants (room_code);
