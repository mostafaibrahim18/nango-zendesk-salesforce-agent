import { config } from '../config.js';

// The policy gate (Option C).
//
// Nango's agent session decides WHICH tools the agent can call and on WHOSE
// accounts. This gate decides whether a specific call SHOULD happen in this
// run: right ticket, right Case, right order, enough evidence. Every tool call
// passes through `check` before it reaches Nango, and through `record` after.

export interface RunFacts {
    ticketId: number;
    caseId: string;
    accountId?: string;
    caseAlreadyUpdated?: boolean; // set when retrying a run whose Case write already succeeded
    onWrite?: (write: 'case_updated' | 'ticket_resolved') => void; // persists each write immediately
}

export interface GateEvent {
    tool: string;
    allowed: boolean;
    reason?: string;
}

type Input = Record<string, unknown>;

export class PolicyGate {
    readonly events: GateEvent[] = [];
    commentsRead = false;
    liveTicketStatus?: string;
    caseUpdated: boolean;
    ticketResolved = false;
    flaggedReason?: string;

    constructor(private readonly facts: RunFacts) {
        this.caseUpdated = facts.caseAlreadyUpdated ?? false;
    }

    // Turns an MCP tool name such as "zendesk__get-ticket" into "zendesk/get-ticket".
    static key(toolName: string): string {
        const [integration, tool] = toolName.includes('__') ? toolName.split('__', 2) : ['', toolName];
        return `${integration}/${tool}`;
    }

    check(toolName: string, input: Input): { allowed: true } | { allowed: false; reason: string } {
        const verdict = this.evaluate(PolicyGate.key(toolName), input);
        this.events.push({ tool: toolName, allowed: verdict === undefined, ...(verdict && { reason: verdict }) });
        return verdict ? { allowed: false, reason: verdict } : { allowed: true };
    }

    // Returns a reason to block, or undefined to allow.
    private evaluate(key: string, input: Input): string | undefined {
        const zd = config.ZENDESK_INTEGRATION_ID;
        const sf = config.SALESFORCE_INTEGRATION_ID;
        const ticketMatches = Number(input['ticket_id']) === this.facts.ticketId;

        switch (key) {
            case `${zd}/get-ticket`:
            case `${zd}/get-ticket-comments`:
                return ticketMatches ? undefined : `only ticket #${this.facts.ticketId} may be read in this run`;

            case `${sf}/get-record`: {
                const sObject = String(input['sObject'] ?? '');
                const recordId = String(input['recordId'] ?? '');
                if (sObject === 'Case') {
                    return recordId === this.facts.caseId ? undefined : `only Case ${this.facts.caseId} may be read`;
                }
                if (sObject === 'Account') {
                    if (!this.facts.accountId) return 'read the linked Case first to learn its Account';
                    return recordId === this.facts.accountId ? undefined : `only Account ${this.facts.accountId} may be read`;
                }
                return `reading ${sObject || 'that object'} is not allowed; only the linked Case and its Account`;
            }

            case `${sf}/update-case`:
                if (input['case_id'] !== this.facts.caseId) return `only the linked Case ${this.facts.caseId} may be updated`;
                if (!this.commentsRead) return 'read the ticket conversation (get-ticket-comments) before deciding';
                if (this.liveTicketStatus === undefined) return 'check the current ticket status (get-ticket) before any write';
                if (['solved', 'closed'].includes(this.liveTicketStatus)) return `ticket is already ${this.liveTicketStatus}; nothing to write`;
                if (this.flaggedReason) return 'this run was already flagged for human review';
                if (this.caseUpdated) return 'the Case was already updated in this run';
                return undefined;

            case `${zd}/resolve-ticket`:
                if (!ticketMatches) return `only ticket #${this.facts.ticketId} may be resolved`;
                if (this.flaggedReason) return 'this run was already flagged for human review';
                if (!this.caseUpdated) return 'update the Salesforce Case first (update-case), then resolve the ticket';
                if (this.liveTicketStatus === undefined) return 'read the current ticket (get-ticket) right before resolving it';
                if (['solved', 'closed'].includes(this.liveTicketStatus)) return `ticket is already ${this.liveTicketStatus}`;
                if (this.ticketResolved) return 'the ticket was already resolved in this run';
                return undefined;

            default:
                // Deny by default: a tool we don't recognize never runs.
                return `tool "${key}" is not allowed by the policy`;
        }
    }

    // Learns from successful tool results (live ticket status, the Case's Account, writes done).
    record(toolName: string, output: unknown): void {
        const key = PolicyGate.key(toolName);
        const data = (output ?? {}) as Record<string, unknown>;
        const zd = config.ZENDESK_INTEGRATION_ID;
        const sf = config.SALESFORCE_INTEGRATION_ID;

        if (key === `${zd}/get-ticket` && typeof data['status'] === 'string') this.liveTicketStatus = data['status'];
        if (key === `${zd}/get-ticket-comments`) this.commentsRead = true;
        if (key === `${sf}/get-record` && typeof data['AccountId'] === 'string') this.facts.accountId = data['AccountId'];
        if (key === `${sf}/update-case`) {
            this.caseUpdated = true;
            this.facts.onWrite?.('case_updated');
        }
        if (key === `${zd}/resolve-ticket`) {
            this.ticketResolved = true;
            this.facts.onWrite?.('ticket_resolved');
        }
    }

    flag(reason: string): void {
        this.flaggedReason = reason;
    }
}
