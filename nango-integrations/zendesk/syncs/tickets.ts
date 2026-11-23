import { createSync } from 'nango';
import { z } from 'zod';

// Customized from Nango's catalog `zendesk/tickets` sync (v3.0.1).
// What we changed and why:
//   1. Runs every minute instead of every hour, so the agent reacts quickly.
//   2. Zendesk's incremental export rejects a start_time newer than one minute,
//      which a once-a-minute sync would hit. We clamp start_time to 61s ago.
//   3. A smaller record model: only the fields the agent and backend use,
//      with custom fields kept as { id, value } so we can read the
//      "Salesforce Case ID" field.

// https://developer.zendesk.com/api-reference/ticketing/tickets/tickets/#json-format
const ZendeskTicketSchema = z.object({
    id: z.number(),
    status: z.string(),
    updated_at: z.string().optional(),
    created_at: z.string().optional(),
    subject: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    priority: z.string().nullable().optional(),
    requester_id: z.number().nullable().optional(),
    assignee_id: z.number().nullable().optional(),
    organization_id: z.number().nullable().optional(),
    tags: z.array(z.string()).optional(),
    custom_fields: z
        .array(z.object({ id: z.number(), value: z.unknown() }).passthrough())
        .optional()
});

const TicketSchema = z.object({
    id: z.string(),
    status: z.string(),
    subject: z.string(),
    description: z.string(),
    priority: z.string(),
    requester_id: z.string(),
    assignee_id: z.string(),
    organization_id: z.string(),
    tags: z.array(z.string()),
    custom_fields: z.array(z.object({ id: z.number(), value: z.string().nullable() })),
    created_at: z.string(),
    updated_at: z.string()
});

// https://developer.zendesk.com/api-reference/ticketing/ticket-management/incremental_exports/
const IncrementalTicketsResponseSchema = z.object({
    tickets: z.array(ZendeskTicketSchema),
    end_time: z.number(),
    next_page: z.string().nullable(),
    count: z.number(),
    end_of_stream: z.boolean()
});

const CheckpointSchema = z.object({
    start_time: z.string()
});

// Zendesk requires start_time to be at least one minute in the past.
const MIN_AGE_SECONDS = 61;

const sync = createSync({
    description: 'Sync Zendesk tickets every minute, with custom fields, for the resolution agent',
    version: '1.0.0',
    frequency: 'every 1 minute',
    autoStart: true,
    endpoints: [{ path: '/syncs/tickets', method: 'POST' }],
    scopes: ['tickets:read'],
    checkpoint: CheckpointSchema,
    models: {
        Ticket: TicketSchema
    },

    exec: async (nango) => {
        const checkpoint = await nango.getCheckpoint();
        const latestAllowed = Math.floor(Date.now() / 1000) - MIN_AGE_SECONDS;
        const saved = checkpoint ? Number(checkpoint['start_time']) : 0;
        const startTime = Math.min(saved, latestAllowed);

        let currentUrl: string | undefined;
        let hasMorePages = true;

        while (hasMorePages) {
            const response = currentUrl
                ? await nango.get({ endpoint: currentUrl, retries: 3 })
                : await nango.get({
                      endpoint: '/api/v2/incremental/tickets',
                      params: { start_time: String(startTime) },
                      retries: 3
                  });

            const parsed = IncrementalTicketsResponseSchema.safeParse(response.data);
            if (!parsed.success) {
                throw new Error(`Failed to parse tickets response: ${parsed.error.message}`);
            }
            const { tickets, end_time, next_page, count, end_of_stream } = parsed.data;

            const deleted = tickets.filter((t) => t.status === 'deleted').map((t) => ({ id: String(t.id) }));
            const records = tickets
                .filter((t) => t.status !== 'deleted')
                .map((t) => ({
                    id: String(t.id),
                    status: t.status,
                    subject: t.subject ?? '',
                    description: t.description ?? '',
                    priority: t.priority ?? '',
                    requester_id: t.requester_id != null ? String(t.requester_id) : '',
                    assignee_id: t.assignee_id != null ? String(t.assignee_id) : '',
                    organization_id: t.organization_id != null ? String(t.organization_id) : '',
                    tags: t.tags ?? [],
                    custom_fields: (t.custom_fields ?? []).map((f) => ({
                        id: f.id,
                        value: f.value == null ? null : String(f.value)
                    })),
                    created_at: t.created_at ?? '',
                    updated_at: t.updated_at ?? ''
                }));

            if (records.length > 0) {
                await nango.batchSave(records, 'Ticket');
            }
            if (deleted.length > 0) {
                await nango.batchDelete(deleted, 'Ticket');
            }

            // Next run starts from where this page ended (clamped again at the start of the next run).
            await nango.saveCheckpoint({ start_time: String(end_time) });

            if (end_of_stream || !next_page || count === 0) {
                hasMorePages = false;
            } else {
                const next = new URL(next_page);
                const nextPath = next.pathname + next.search;
                hasMorePages = nextPath !== currentUrl;
                currentUrl = nextPath;
            }
        }
    }
});

export type NangoSyncLocal = Parameters<(typeof sync)['exec']>[0];
export default sync;
