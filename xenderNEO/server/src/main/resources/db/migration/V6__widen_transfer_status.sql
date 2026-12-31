-- V6: Give transfer_logs.status headroom beyond 20-char "waiting_for_approval"

ALTER TABLE transfer_logs
    ALTER COLUMN status TYPE VARCHAR(32);
