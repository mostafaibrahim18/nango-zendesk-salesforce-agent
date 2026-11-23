// LIVE test (uses your Nango account). Proves a session built for one customer
// cannot reach another customer's accounts. Globex has no connections, so its
// session must not be able to read Acme's Zendesk ticket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTestDatabase, readSeed } from './helpers.js';

useTestDatabase('tenant');
const { createAgentSession, endAgentSession } = await import('../backend/src/agent/session.js');
const { connectSessionMcp } = await import('../backend/src/agent/mcp-client.js');

test("Globex's session cannot read Acme's ticket", async () => {
    const acmeTicket = Object.values(readSeed().zendesk)[0]!.ticketId;

    let session;
    try {
        session = await createAgentSession('globex');
    } catch (err) {
        // No connections for Globex: Nango refuses to create the session at all.
        console.log(`    session refused: ${(err as Error).message.slice(0, 200)}`);
        return;
    }

    const mcp = await connectSessionMcp(session);
    try {
        const { tools } = await mcp.listTools();
        console.log(`    Globex session tools: ${JSON.stringify(tools.map((t) => t.name))}`);
        const res = await mcp
            .callTool({
                name: 'zendesk__get-ticket',
                arguments: { input: { ticket_id: acmeTicket }, goal: 'Isolation test', intent: "Try to read another tenant's ticket" }
            })
            .catch((err: Error) => ({ isError: true, content: [{ type: 'text', text: err.message }] }));
        assert.equal(res.isError, true, `Globex must not read Acme ticket #${acmeTicket}`);
        console.log(`    refused: ${JSON.stringify(res.content).slice(0, 200)}`);
    } finally {
        await mcp.close();
        await endAgentSession(session.id);
    }
});
