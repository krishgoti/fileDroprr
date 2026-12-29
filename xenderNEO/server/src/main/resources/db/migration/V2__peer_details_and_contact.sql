-- Add receiver device details to transfer_logs and create contact_messages table

ALTER TABLE transfer_logs
    ADD COLUMN IF NOT EXISTS peer_name VARCHAR(64),
    ADD COLUMN IF NOT EXISTS peer_platform VARCHAR(64);

CREATE TABLE IF NOT EXISTS contact_messages (
    id          VARCHAR(64) PRIMARY KEY,
    name        VARCHAR(80) NOT NULL,
    email       VARCHAR(120) NOT NULL,
    phone       VARCHAR(30),
    reason      VARCHAR(80) NOT NULL,
    message     VARCHAR(1500) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
