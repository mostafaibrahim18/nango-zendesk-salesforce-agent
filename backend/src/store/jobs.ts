import { db } from './db.js';

export interface Job {
    id: number;
    idempotency_key: string;
    tenant_id: string;
    connection_id: string;
    ticket_id: string;
    ticket_updated_at: string;
    status: 'queued' | 'running' | 'done' | 'skipped' | 'failed';
    attempts: number;
    note: string | null;
}

export interface NewJob {
    tenantId: string;
    connectionId: string;
    ticketId: string;
    ticketUpdatedAt: string;
}

const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO jobs (idempotency_key, tenant_id, connection_id, ticket_id, ticket_updated_at)
     VALUES (?, ?, ?, ?, ?)`
);

// Returns true if the job is new, false if this exact ticket version was already queued.
export function enqueueJob(job: NewJob): boolean {
    const key = `${job.tenantId}:${job.ticketId}:${job.ticketUpdatedAt}`;
    const result = insertStmt.run(key, job.tenantId, job.connectionId, job.ticketId, job.ticketUpdatedAt);
    return Number(result.changes) === 1;
}

const claimStmt = db.prepare(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = datetime('now')
     WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1)
     RETURNING *`
);

// Atomically takes the oldest queued job.
export function claimNextJob(): Job | undefined {
    return claimStmt.get() as Job | undefined;
}

const finishStmt = db.prepare(`UPDATE jobs SET status = ?, note = ?, updated_at = datetime('now') WHERE id = ?`);

export function finishJob(id: number, status: 'done' | 'skipped' | 'failed', note?: string): void {
    finishStmt.run(status, note ?? null, id);
}

// After a restart, jobs left "running" by a crash go back to the queue.
db.prepare(`UPDATE jobs SET status = 'queued' WHERE status = 'running'`).run();

const requeueStmt = db.prepare(`UPDATE jobs SET status = 'queued', note = ?, updated_at = datetime('now') WHERE id = ?`);

// Puts a job back in the queue (used after a partial run).
export function requeueJob(id: number, note: string): void {
    requeueStmt.run(note, id);
}

// Write progress per job, saved the moment each write succeeds. If the process
// dies mid-run, the retry knows which writes already happened and skips them.
db.exec(`CREATE TABLE IF NOT EXISTS job_writes (
    job_id     INTEGER NOT NULL,
    write      TEXT NOT NULL,      -- 'case_updated' | 'ticket_resolved'
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (job_id, write)
)`);

const markWriteStmt = db.prepare(`INSERT OR IGNORE INTO job_writes (job_id, write) VALUES (?, ?)`);
const hasWriteStmt = db.prepare(`SELECT 1 FROM job_writes WHERE job_id = ? AND write = ?`);

export function markWrite(jobId: number, write: 'case_updated' | 'ticket_resolved'): void {
    markWriteStmt.run(jobId, write);
}

export function hasWrite(jobId: number, write: 'case_updated' | 'ticket_resolved'): boolean {
    return hasWriteStmt.get(jobId, write) !== undefined;
}
