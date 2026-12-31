-- V5: Widen session_files.id so server-scoped "<sessionCode>:<fileId>" composite keys never collide across sessions

ALTER TABLE session_files
    ALTER COLUMN id TYPE VARCHAR(128);
