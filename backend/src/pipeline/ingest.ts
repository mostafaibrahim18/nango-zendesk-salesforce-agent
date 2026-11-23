import { nango } from '../lib/nango.js';
import { config } from '../config.js';
import { transaction } from '../store/db.js';
import { getCursor, setCursor } from '../store/cursors.js';
import { enqueueJob, type NewJob } from '../store/jobs.js';

const MODEL = 'Ticket';

interface TicketRecord {
    id: string;
    updated_at: string;
}

// Reads what changed in Nango's records cache since our last cursor and
// turns each changed ticket into a queued job.
//
// The first time we see a connection there is no cursor yet. We then only
// record where the cache currently ends (a "baseline") and queue nothing,
// so connecting an account with a long ticket history doesn't wake the
// agent hundreds of times.
export async function ingestTicketChanges(tenantId: string, connectionId: string) {
    const stored = getCursor(connectionId, MODEL);
    const isBaseline = stored === undefined;

    const jobs: NewJob[] = [];
    let cursor: string | null = stored ?? null;
    let lastCursor = stored;

    do {
        const page = await nango.listRecords<TicketRecord>({
            providerConfigKey: config.ZENDESK_INTEGRATION_ID,
            connectionId,
            model: MODEL,
            cursor,
            limit: 100
        });

        for (const record of page.records) {
            lastCursor = record._nango_metadata.cursor;
            if (!isBaseline && record._nango_metadata.last_action !== 'DELETED') {
                jobs.push({ tenantId, connectionId, ticketId: record.id, ticketUpdatedAt: record.updated_at });
            }
        }
        cursor = page.next_cursor;
    } while (cursor);

    // Jobs and cursor are saved together: either both land or neither does.
    let queued = 0;
    transaction(() => {
        for (const job of jobs) {
            if (enqueueJob(job)) queued++;
        }
        if (lastCursor) setCursor(connectionId, MODEL, lastCursor);
    });

    return { isBaseline, changed: jobs.length, queued };
}
