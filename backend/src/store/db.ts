import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

// One local SQLite file holds everything the app must remember:
// queued jobs, sync cursors, and the audit record of every agent run.
// Nango's records cache is not our database (payloads are pruned after 30 days).
// Uses Node's built-in SQLite (Node 22.13+), so there is nothing native to install.

const dbPath = path.resolve(process.cwd(), '..', config.DATABASE_PATH);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS sync_cursors (
    connection_id TEXT NOT NULL,
    model         TEXT NOT NULL,
    cursor        TEXT NOT NULL,
    updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (connection_id, model)
);

CREATE TABLE IF NOT EXISTS jobs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key   TEXT NOT NULL UNIQUE,   -- tenant:ticket:updated_at
    tenant_id         TEXT NOT NULL,
    connection_id     TEXT NOT NULL,
    ticket_id         TEXT NOT NULL,
    ticket_updated_at TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'queued', -- queued | running | done | skipped | failed
    attempts          INTEGER NOT NULL DEFAULT 0,
    note              TEXT,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status, id);
`);

// Runs `fn` inside a transaction: all of its writes land, or none do.
export function transaction<T>(fn: () => T): T {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }
}
