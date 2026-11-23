import { db } from './db.js';

// Where we are in Nango's records cache, per connection and model.
// Saved in the same transaction as the jobs it produced, so a crash can
// never skip changes (worst case we read some twice, and the job's
// idempotency key absorbs the duplicate).

const getStmt = db.prepare('SELECT cursor FROM sync_cursors WHERE connection_id = ? AND model = ?');
const setStmt = db.prepare(
    `INSERT INTO sync_cursors (connection_id, model, cursor) VALUES (?, ?, ?)
     ON CONFLICT (connection_id, model) DO UPDATE SET cursor = excluded.cursor, updated_at = datetime('now')`
);

export function getCursor(connectionId: string, model: string): string | undefined {
    const row = getStmt.get(connectionId, model) as { cursor: string } | undefined;
    return row?.cursor;
}

export function setCursor(connectionId: string, model: string, cursor: string): void {
    setStmt.run(connectionId, model, cursor);
}
