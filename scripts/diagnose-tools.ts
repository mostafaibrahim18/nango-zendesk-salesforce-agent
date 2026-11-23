// Calls the same Nango tools three ways to find where a failure comes from.
// Usage (from the project root): npm --prefix backend exec -- tsx ../scripts/diagnose-tools.ts
import fs from 'node:fs';
import path from 'node:path';
import { nango } from '../backend/src/lib/nango.js';
import { config } from '../backend/src/config.js';
import { getTenantConnection } from '../backend/src/tenancy/connections.js';
import { createAgentSession, endAgentSession } from '../backend/src/agent/session.js';
import { connectSessionMcp } from '../backend/src/agent/mcp-client.js';

const seed = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '..', 'data', 'seed.json'), 'utf8'));
const ticketId: number = seed.zendesk['confirmed-fix'].ticketId;
const caseId: string = seed.salesforce['confirmed-fix'].caseId;

function show(label: string, value: unknown) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    console.log(`\n=== ${label}\n${text.slice(0, 600)}`);
}

async function direct(integration: string, connectionId: string, name: string, input: Record<string, unknown>) {
    try {
        const out = await nango.callTool({ connectionId, name }, { input }, { 'provider-config-key': integration });
        show(`DIRECT ${integration}/${name}: OK`, out);
    } catch (err: any) {
        show(`DIRECT ${integration}/${name}: FAILED`, err?.response?.data ?? err?.message ?? err);
    }
}

async function main() {
    const zd = await getTenantConnection('acme', config.ZENDESK_INTEGRATION_ID);
    const sf = await getTenantConnection('acme', config.SALESFORCE_INTEGRATION_ID);

    // 1. Nango tool-call API, no agent session involved.
    await direct(config.ZENDESK_INTEGRATION_ID, zd.connectionId, 'get-ticket-comments', { ticket_id: ticketId });
    await direct(config.ZENDESK_INTEGRATION_ID, zd.connectionId, 'get-ticket', { ticket_id: ticketId });
    await direct(config.SALESFORCE_INTEGRATION_ID, sf.connectionId, 'get-record', { sObject: 'Case', recordId: caseId });

    // 2. Same tools through an agent session's MCP server, called directly (no model).
    const session = await createAgentSession('acme');
    const mcp = await connectSessionMcp(session);
    try {
        const call = async (name: string, input: Record<string, unknown>) => {
            const out = await mcp.callTool({ name, arguments: { input, goal: 'Diagnose tool calls', intent: `Test ${name}` } });
            show(`MCP ${name}: ${out.isError ? 'FAILED' : 'OK'}`, out.content);
        };
        await call('zendesk__get-ticket-comments', { ticket_id: ticketId });
        await call('zendesk__get-ticket', { ticket_id: ticketId });
        await call('salesforce__get-record', { sObject: 'Case', recordId: caseId });
    } finally {
        await mcp.close();
        await endAgentSession(session.id);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
