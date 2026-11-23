import type { SyncedTicket } from './context.js';

export const AI_TAG = 'ai-resolved';

// Cheap, deterministic checks that run before any model call.
// Returns a reason to skip, or undefined if the ticket should be evaluated.
export function skipReason(ticket: SyncedTicket | undefined): string | undefined {
    if (!ticket) return 'ticket not found in synced records';
    if (ticket.status === 'solved' || ticket.status === 'closed') {
        // Also covers our own write: resolving a ticket changes it, the sync
        // picks that change up, and without this check the agent would wake
        // itself up again.
        return `ticket already ${ticket.status}`;
    }
    if (ticket.tags.includes(AI_TAG)) return `ticket carries the ${AI_TAG} tag`;
    return undefined;
}
