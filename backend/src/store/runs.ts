import { db } from './db.js';

// The audit record of every agent run: what it read, what it was blocked
// from doing, what it wrote, and why. Nango's logs show the integration
// side; this table shows the decision side.

db.exec(`
CREATE TABLE IF NOT EXISTS runs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id           INTEGER NOT NULL,
    tenant_id        TEXT NOT NULL,
    ticket_id        TEXT NOT NULL,
    case_id          TEXT,
    outcome          TEXT NOT NULL,     -- resolved | held | partial | no_decision | skipped | error
    case_updated     INTEGER NOT NULL DEFAULT 0,
    ticket_resolved  INTEGER NOT NULL DEFAULT 0,
    flagged_reason   TEXT,
    model            TEXT,
    steps            INTEGER,
    input_tokens     INTEGER,
    output_tokens    INTEGER,
    duration_ms      INTEGER,
    tool_calls       TEXT,              -- JSON
    gate_events      TEXT,              -- JSON
    session_tools    TEXT,              -- JSON: the tool names the session exposed
    final_text       TEXT,
    error            TEXT,
    created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export interface RunRecord {
    jobId: number;
    tenantId: string;
    ticketId: string;
    caseId?: string;
    outcome: string;
    caseUpdated?: boolean;
    ticketResolved?: boolean;
    flaggedReason?: string;
    model?: string;
    steps?: number;
    inputTokens?: number;
    outputTokens?: number;
    durationMs?: number;
    toolCalls?: unknown;
    gateEvents?: unknown;
    sessionTools?: unknown;
    finalText?: string;
    error?: string;
}

const insertStmt = db.prepare(`
INSERT INTO runs (job_id, tenant_id, ticket_id, case_id, outcome, case_updated, ticket_resolved, flagged_reason,
                  model, steps, input_tokens, output_tokens, duration_ms, tool_calls, gate_events, session_tools, final_text, error)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

export function saveRun(r: RunRecord): void {
    insertStmt.run(
        r.jobId, r.tenantId, r.ticketId, r.caseId ?? null, r.outcome,
        r.caseUpdated ? 1 : 0, r.ticketResolved ? 1 : 0, r.flaggedReason ?? null,
        r.model ?? null, r.steps ?? null, r.inputTokens ?? null, r.outputTokens ?? null, r.durationMs ?? null,
        r.toolCalls ? JSON.stringify(r.toolCalls) : null,
        r.gateEvents ? JSON.stringify(r.gateEvents) : null,
        r.sessionTools ? JSON.stringify(r.sessionTools) : null,
        r.finalText ?? null, r.error ?? null
    );
}
