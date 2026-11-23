import { config } from '../config.js';

// Nango agent sessions are created over HTTP (the Node SDK has no method for them yet).
// One session = one tenant's connections + an explicit list of tools + an expiry.

export interface AgentSession {
    id: string;
    token: string;
    mcpUrl: string;
}

// The only tools the agent can ever see or call. Everything else in Nango's
// catalog (delete-record, composite requests, update-record, ...) is out of reach.
export const SESSION_TOOLS = {
    [config.ZENDESK_INTEGRATION_ID]: ['get-ticket', 'get-ticket-comments', 'resolve-ticket'],
    [config.SALESFORCE_INTEGRATION_ID]: ['get-record', 'update-case']
};

export async function createAgentSession(tenantId: string): Promise<AgentSession> {
    const toolset = Object.fromEntries(
        Object.entries(SESSION_TOOLS).map(([integration, tools]) => [integration, { allow: { tools } }])
    );

    const res = await fetch(`${config.NANGO_HOST}/sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.NANGO_SECRET_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            // Whose accounts: selected by the tag our backend stamped at connect time.
            tenant: { connections: { any: [{ tags: { organization_id: tenantId } }] } },
            // What it may run: an allowlist per integration (the actual permission boundary).
            toolset,
            // What it sees up front: the same five tools, so it needs no tool search.
            pinned_tools: SESSION_TOOLS,
            // No meta tools: no search, no generic execute, and above all no raw proxy,
            // which would bypass the allowlist.
            meta_tools: {
                nango_tool_search: false,
                nango_execute: false,
                nango_proxy: false,
                nango_create_connection: false
            },
            expires_in: config.AGENT_SESSION_TTL
        })
    });

    const body = (await res.json()) as { data?: { session_id: string; session_token: string; mcp_url: string } };
    if (!res.ok || !body.data) {
        throw new Error(`Nango session creation failed (${res.status}): ${JSON.stringify(body)}`);
    }
    return { id: body.data.session_id, token: body.data.session_token, mcpUrl: body.data.mcp_url };
}

// Ends the session as soon as the run is over, instead of waiting for it to expire.
export async function endAgentSession(sessionId: string): Promise<void> {
    await fetch(`${config.NANGO_HOST}/sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${config.NANGO_SECRET_KEY}` }
    }).catch(() => undefined);
}
