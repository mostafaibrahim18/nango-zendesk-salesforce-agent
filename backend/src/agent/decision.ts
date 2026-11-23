import type { PolicyGate } from './policy-gate.js';

// What happened in a run, derived from what the gate actually saw succeed,
// not from what the model says it did.
export type Outcome = 'resolved' | 'held' | 'partial' | 'no_decision';

export function outcomeOf(gate: PolicyGate): Outcome {
    if (gate.caseUpdated && gate.ticketResolved) return 'resolved';
    if (gate.caseUpdated && !gate.ticketResolved) return 'partial'; // Case written, ticket not: retry the ticket only
    if (gate.flaggedReason) return 'held';
    return 'no_decision';
}
