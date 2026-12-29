-- V4: Verifiable server-issued device identity (SHA-256 token hash only — zero raw secrets stored)

ALTER TABLE devices
    ADD COLUMN IF NOT EXISTS auth_token_hash VARCHAR(64);
