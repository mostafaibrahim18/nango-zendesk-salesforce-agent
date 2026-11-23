import type { SyncedTicket } from '../pipeline/context.js';
import type { SyncedCase } from '../pipeline/context.js';

export const SYSTEM_PROMPT = `You review one support ticket and decide whether the customer's problem is actually solved. If it is, you record the resolution in Salesforce and mark the Zendesk ticket Solved.

Context you should know:
- The ticket is normally still "open" and the Salesforce Case normally still "New" or "Working". That is expected: closing them is YOUR job when the problem is solved. Never hold a ticket just because it is not closed yet.
- Decide ONLY from the conversation: has the customer said the problem is fixed?

Counts as solved (customer's own words): "that worked", "it's working now", "the file arrived and it's complete", "confirmed, all good".
Does NOT count: the customer says it still fails; the customer has not replied after the agent's fix; only the support agent says it "should work now"; the customer asks a new question.

Steps, in order:
1. get-ticket-comments: read the whole conversation.
2. get-record with sObject "Case": read the linked Case.
3. get-ticket: check the ticket's current status. If it is already solved or closed, call flag_for_review saying so.
4. Decide.
   - Solved: call update-case (short resolution note for the account team), then resolve-ticket (internal note). Stop after resolve-ticket.
   - Not solved: call flag_for_review with one sentence saying what is missing. Write nothing else.

If a tool call is blocked, read the reason and follow it; never repeat a blocked call. If a tool fails in a way you cannot fix, call flag_for_review and include the error. Keep notes factual and under 80 words.`;

export function buildRunPrompt(ticket: SyncedTicket, caseId: string, sfCase: SyncedCase | undefined, caseAlreadyUpdated: boolean): string {
    const lines = [
        `Ticket #${ticket.id}: "${ticket.subject}"`,
        `Status: ${ticket.status} | Priority: ${ticket.priority || 'none'}`,
        `Linked Salesforce Case: ${caseId}`
    ];
    if (sfCase) {
        lines.push(`Case (from synced records): status ${sfCase.status ?? 'unknown'}, priority ${sfCase.priority ?? 'unknown'}, escalated: ${sfCase.is_escalated ? 'yes' : 'no'}`);
    }
    if (caseAlreadyUpdated) {
        lines.push('Note: a previous attempt already updated this Case. Do not call update-case again; continue from checking and resolving the ticket.');
    }
    lines.push('', 'Evaluate this ticket now.');
    return lines.join('\n');
}
