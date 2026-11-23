// LIVE test (uses your Nango account). Proves the boundary is enforced by Nango
// itself, not only by our policy gate:
//   - the session exposes exactly our five tools, and no meta tools
//   - calling a catalog tool outside the toolset is refused before it reaches Salesforce/Zendesk
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { useTestDatabase } from './helpers.js';

useTestDatabase('toolset');
const { createAgentSession, endAgentSession } = await import('../backend/src/agent/session.js');
const { connectSessionMcp } = await import('../backend/src/agent/mcp-client.js');

let session: Awaited<ReturnType<typeof createAgentSession>>;
let mcp: Awaited<ReturnType<typeof connectSessionMcp>>;

before(async () => {
    session = await createAgentSession('acme');
    mcp = await connectSessionMcp(session);
});
after(async () => {
    await mcp?.close();
    if (session) await endAgentSession(session.id);
});

test('the session exposes exactly the five allowed tools', async () => {
    const { tools } = await mcp.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
        'salesforce__get-record',
        'salesforce__update-case',
        'zendesk__get-ticket',
        'zendesk__get-ticket-comments',
        'zendesk__resolve-ticket'
    ]);
});

for (const tool of ['salesforce__delete-record', 'salesforce__update-record', 'zendesk__update-ticket', 'nango_proxy']) {
    test(`Nango refuses ${tool} (not in the toolset)`, async () => {
        let message = '';
        try {
            const res = await mcp.callTool({
                name: tool,
                // Harmless placeholder IDs: even a mistake could not touch real data.
                arguments: { input: { sObject: 'Case', recordId: '500000000000000AAA', ticket_id: 999999999 }, goal: 'Boundary test', intent: 'Call a tool that is not allowed' }
            });
            assert.equal(res.isError, true, 'the call must fail');
            message = JSON.stringify(res.content);
        } catch (err) {
            message = err instanceof Error ? err.message : String(err);
        }
        // A tool that actually executed reports "ran on integration ..." in its error.
        assert.doesNotMatch(message, /ran on integration/, `Nango should refuse before running it: ${message}`);
        console.log(`    refused: ${message.slice(0, 160)}`);
    });
}
