import { createMCPClient } from '@ai-sdk/mcp';
import type { AgentSession } from './session.js';

// Opens an MCP client on a Nango agent session (Streamable HTTP, session token as bearer).
export function connectSessionMcp(session: AgentSession) {
    return createMCPClient({
        transport: { type: 'http', url: session.mcpUrl, headers: { Authorization: `Bearer ${session.token}` } }
    });
}
