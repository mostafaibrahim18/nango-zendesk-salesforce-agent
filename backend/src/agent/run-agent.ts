import { createMCPClient } from '@ai-sdk/mcp';
import { createOpenAI } from '@ai-sdk/openai';
import { dynamicTool, generateText, jsonSchema, stepCountIs, type ToolSet } from 'ai';
import { config } from '../config.js';
import { createAgentSession, endAgentSession } from './session.js';
import { PolicyGate, type RunFacts } from './policy-gate.js';
import { localTools } from './local-tools.js';
import { SYSTEM_PROMPT } from './prompt.js';
import { outcomeOf, type Outcome } from './decision.js';

export interface ToolCallLog {
    tool: string;
    input: unknown;
    ok: boolean;
    blocked?: string;
    error?: string;
}

export interface AgentRunResult {
    outcome: Outcome;
    flaggedReason?: string;
    finalText: string;
    steps: number;
    toolCalls: ToolCallLog[];
    gate: PolicyGate;
    sessionTools: string[];
    usage: { inputTokens?: number; outputTokens?: number };
}

const openai = createOpenAI({ apiKey: config.OPENAI_API_KEY });

// MCP tool results arrive as { content: [{ type: 'text', text }], structuredContent?, isError? }.
function parseMcpResult(result: unknown): { ok: boolean; data: unknown } {
    const r = (result ?? {}) as { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
    if (r.structuredContent !== undefined) return { ok: !r.isError, data: r.structuredContent };
    const text = r.content?.find((c) => c.type === 'text')?.text;
    if (text === undefined) return { ok: !r.isError, data: result };
    try {
        return { ok: !r.isError, data: JSON.parse(text) };
    } catch {
        return { ok: !r.isError, data: text };
    }
}

type JsonObject = Record<string, any>;

// Turns Nango's { input: { $ref }, goal, intent } schema into one flat object
// schema the model can follow: the tool's own fields, plus goal and intent.
export function flattenNangoSchema(schema: JsonObject): JsonObject {
    const props = (schema['properties'] ?? {}) as JsonObject;
    let inner = (props['input'] ?? {}) as JsonObject;
    const ref = inner['$ref'];
    if (typeof ref === 'string') {
        const key = ref.split('/').pop()!;
        inner = (schema['definitions']?.[key] ?? schema['$defs']?.[key] ?? {}) as JsonObject;
    }
    const innerProps = (inner['properties'] ?? {}) as JsonObject;
    const innerRequired = (inner['required'] ?? []) as string[];
    const extra = Object.fromEntries(['goal', 'intent'].filter((k) => props[k]).map((k) => [k, props[k]]));
    return {
        type: 'object',
        properties: { ...innerProps, ...extra },
        required: [...innerRequired, ...Object.keys(extra)],
        additionalProperties: false
    };
}

// Puts tool arguments in the shape Nango's session MCP server expects:
// { input: { ...tool arguments }, goal?, intent? }.
export function toNangoArgs(rawInput: unknown): { input: Record<string, unknown>; goal?: unknown; intent?: unknown } {
    const args = (rawInput ?? {}) as Record<string, unknown>;
    const { goal, intent, input, ...rest } = args;
    const merged = { ...((input as Record<string, unknown> | undefined) ?? {}), ...rest };
    return { input: merged, ...(goal !== undefined && { goal }), ...(intent !== undefined && { intent }) };
}

export async function runAgent(tenantId: string, facts: RunFacts, prompt: string): Promise<AgentRunResult> {
    if (!config.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set in .env');

    const gate = new PolicyGate(facts);
    const toolCalls: ToolCallLog[] = [];

    // 1. A short-lived Nango session scoped to this tenant and five tools.
    const session = await createAgentSession(tenantId);

    // 2. The MCP client runs HERE, in our backend, so every call passes our gate.
    const mcp = await createMCPClient({
        transport: { type: 'http', url: session.mcpUrl, headers: { Authorization: `Bearer ${session.token}` } }
    });

    try {
        // 3. Build one model-facing tool per Nango tool, each passing through our gate.
        //    Nango describes tool arguments as { input: <$ref to the tool's schema>, goal, intent }.
        //    We show the model a flat schema (the tool's own fields + goal + intent) and build
        //    the exact { input, goal, intent } shape ourselves when calling the session.
        const { tools: listed } = await mcp.listTools();
        const sessionTools = listed.map((t) => t.name);

        const gatedTools: ToolSet = {};
        for (const def of listed) {
            const name = def.name;
            gatedTools[name] = dynamicTool({
                description: def.description ?? name,
                inputSchema: jsonSchema(flattenNangoSchema(def.inputSchema as JsonObject)),
                execute: async (rawInput: unknown) => {
                    const forwarded = toNangoArgs(rawInput);
                    const input = forwarded.input;

                    const verdict = gate.check(name, input);
                    if (!verdict.allowed) {
                        toolCalls.push({ tool: name, input, ok: false, blocked: verdict.reason });
                        return { error: `Blocked by policy: ${verdict.reason}` };
                    }

                    let result: unknown;
                    try {
                        result = await mcp.callTool({ name, arguments: forwarded });
                    } catch (err) {
                        // Transport-level failure: report it to the model instead of crashing the run.
                        const message = err instanceof Error ? err.message : String(err);
                        toolCalls.push({ tool: name, input, ok: false, error: message });
                        console.warn(`[agent] ${name} threw: ${message}`);
                        return { error: message };
                    }

                    const parsed = parseMcpResult(result);
                    if (parsed.ok) {
                        toolCalls.push({ tool: name, input, ok: true });
                        gate.record(name, parsed.data);
                        return parsed.data;
                    }
                    const message = typeof parsed.data === 'string' ? parsed.data : JSON.stringify(parsed.data);
                    toolCalls.push({ tool: name, input, ok: false, error: message.slice(0, 2000) });
                    console.warn(`[agent] ${name} returned an error: ${message.slice(0, 500)} | model sent: ${JSON.stringify(rawInput)}`);
                    return { error: message };
                }
            });
        }

        // 4. The model loop.
        //    - One tool call per step (no parallel calls), so the order the gate enforces
        //      is the order things actually happen.
        //    - The model must call a tool at every step.
        //    - The run ends on what actually happened (ticket resolved, or flagged for a
        //      human), never on what the model merely attempted, or when steps run out.
        const result = await generateText({
            model: openai(config.AGENT_MODEL),
            system: SYSTEM_PROMPT,
            prompt,
            tools: { ...gatedTools, ...localTools(gate) },
            toolChoice: 'required',
            providerOptions: { openai: { parallelToolCalls: false } },
            stopWhen: [stepCountIs(config.AGENT_MAX_STEPS), () => gate.ticketResolved || gate.flaggedReason !== undefined]
        });

        return {
            outcome: outcomeOf(gate),
            ...(gate.flaggedReason && { flaggedReason: gate.flaggedReason }),
            finalText: result.text,
            steps: result.steps.length,
            toolCalls,
            gate,
            sessionTools,
            usage: { inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens }
        };
    } finally {
        await mcp.close();
        await endAgentSession(session.id);
    }
}
