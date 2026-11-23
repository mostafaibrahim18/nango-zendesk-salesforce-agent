// Prints every agent run from the local database: outcome, effort and cost.
// Usage (from the project root): npm run runs
import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.cwd(), '..', 'data', 'agent.db');
if (!fs.existsSync(dbPath)) {
    console.log('No runs yet (data/agent.db does not exist).');
    process.exit(0);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const rows = db
    .prepare(
        `SELECT job_id AS job, ticket_id AS ticket, outcome, steps,
                input_tokens AS tokens_in, output_tokens AS tokens_out,
                ROUND(duration_ms / 1000.0, 1) AS seconds,
                COALESCE(flagged_reason, error, '') AS reason
         FROM runs ORDER BY id`
    )
    .all() as Array<Record<string, unknown>>;

// Keep the table narrow enough for a terminal: long reasons are cut short.
// The full reason stays in the database.
const MAX_REASON = 60;
for (const row of rows) {
    const reason = String(row.reason ?? '');
    row.reason = reason.length > MAX_REASON ? reason.slice(0, MAX_REASON - 1) + '…' : reason;
}
console.table(rows);
