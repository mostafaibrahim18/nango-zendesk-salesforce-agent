// Creates one Zendesk ticket per scenario, with the conversation and the
// "Salesforce Case ID" custom field set to the matching Case.
// Runs after seed-salesforce.ts (it reads the Case IDs from data/seed.json).

import fs from 'node:fs';
import path from 'node:path';
import { nango } from '../backend/src/lib/nango.js';
import { config } from '../backend/src/config.js';
import { getTenantConnection } from '../backend/src/tenancy/connections.js';
import { SCENARIOS } from './seed-data.js';

const SEED_FILE = path.resolve(process.cwd(), '..', 'data', 'seed.json');

async function main() {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')) as {
        tenant: string;
        salesforce: Record<string, { caseId: string }>;
        zendesk?: Record<string, { ticketId: number }>;
    };

    const { connectionId } = await getTenantConnection(seed.tenant, config.ZENDESK_INTEGRATION_ID);
    const base = { providerConfigKey: config.ZENDESK_INTEGRATION_ID, connectionId };
    seed.zendesk = {};

    for (const s of SCENARIOS) {
        const caseId = seed.salesforce[s.key]?.caseId;
        if (!caseId) throw new Error(`No Salesforce Case for scenario "${s.key}". Run seed-salesforce first.`);

        const [first, ...rest] = s.conversation;

        // 1. Create the ticket from the customer's first message, linked to the Case.
        const created = await nango.post({
            ...base,
            endpoint: '/api/v2/tickets.json',
            data: {
                ticket: {
                    subject: s.subject,
                    comment: { body: first!.body },
                    requester: s.customer,
                    priority: s.casePriority === 'High' ? 'high' : 'normal',
                    tags: ['nango-demo'],
                    custom_fields: [{ id: config.ZENDESK_CASE_ID_FIELD_ID, value: caseId }]
                }
            }
        });
        const ticket = (created.data as { ticket: { id: number; requester_id: number } }).ticket;

        // 2. Add the rest of the conversation, in order.
        for (const message of rest) {
            await nango.put({
                ...base,
                endpoint: `/api/v2/tickets/${ticket.id}.json`,
                data: {
                    ticket: {
                        comment: {
                            body: message.body,
                            public: true,
                            ...(message.from === 'customer' && { author_id: ticket.requester_id })
                        }
                    }
                }
            });
        }

        seed.zendesk[s.key] = { ticketId: ticket.id };
        console.log(`Zendesk: ticket #${ticket.id} "${s.subject}" -> Case ${caseId} (expected: ${s.expected})`);
    }

    fs.writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
    console.log(`Saved IDs to ${SEED_FILE}`);
}

main().catch((err) => {
    console.error(err?.response?.data ?? err);
    process.exit(1);
});
