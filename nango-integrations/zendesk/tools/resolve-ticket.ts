import { createTool } from 'nango';
import * as z from 'zod';

// A deliberately narrow write tool. Compare with the catalog `update-ticket`,
// which can change any field (and even offers status "closed", which Zendesk
// rejects). This tool can do exactly one thing: mark a ticket Solved with an
// internal resolution note and the `ai-resolved` tag.

const AI_TAG = 'ai-resolved';

export default createTool({
    description: 'Mark a Zendesk ticket as Solved, with an internal resolution note and the ai-resolved tag.',
    input: z.object({
        ticket_id: z.number().int().positive().describe('The Zendesk ticket ID. Example: 42'),
        resolution_note: z
            .string()
            .min(20)
            .max(2000)
            .describe('Internal note explaining what resolved the issue, based on the ticket conversation.')
    }),
    output: z.object({
        id: z.number(),
        status: z.string(),
        tags: z.array(z.string()),
        updated_at: z.string()
    }),
    meta: {
        instructions:
            'Use only after the related Salesforce Case has been updated, and only when the conversation shows the issue is actually resolved. Zendesk closes Solved tickets automatically later; never try to close a ticket directly.'
    },
    exec: async (nango, trigger) => {
        const { ticket_id, resolution_note } = trigger.input;

        // 1. Solve the ticket and add the internal note.
        // No automatic retries: the update adds a comment, and a retry after a timeout
        // could post the note twice. (The tag and read calls below are safe to retry.)
        // https://developer.zendesk.com/api-reference/ticketing/tickets/tickets/#update-ticket
        await nango.put({
            endpoint: `/api/v2/tickets/${ticket_id}.json`,
            data: {
                ticket: {
                    status: 'solved',
                    comment: { body: resolution_note, public: false }
                }
            }
        });

        // 2. Add the ai-resolved tag. The "add tags" endpoint appends without replacing
        // existing tags (the single-ticket update ignores `additional_tags`, and `tags`
        // would overwrite every tag on the ticket).
        // https://developer.zendesk.com/api-reference/ticketing/ticket-management/tags/#add-tags
        await nango.put({
            endpoint: `/api/v2/tickets/${ticket_id}/tags.json`,
            data: { tags: [AI_TAG] },
            retries: 3
        });

        // 3. Read the ticket back, so the result reflects what Zendesk actually stored.
        const response = await nango.get({ endpoint: `/api/v2/tickets/${ticket_id}.json`, retries: 3 });

        const { ticket } = z
            .object({
                ticket: z.object({
                    id: z.number(),
                    status: z.string(),
                    tags: z.array(z.string()).optional(),
                    updated_at: z.string()
                })
            })
            .parse(response.data);

        return {
            id: ticket.id,
            status: ticket.status,
            tags: ticket.tags ?? [],
            updated_at: ticket.updated_at
        };
    }
});
