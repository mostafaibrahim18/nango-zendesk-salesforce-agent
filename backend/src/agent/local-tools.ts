import { tool } from 'ai';
import { z } from 'zod';
import type { PolicyGate } from './policy-gate.js';

// Tools that run in our backend, not on Nango. `flag_for_review` is how the
// agent says "I'm not confident this is resolved": it writes nothing to
// Zendesk or Salesforce and ends the run.
export function localTools(gate: PolicyGate) {
    return {
        flag_for_review: tool({
            description:
                'Hand the ticket to a human instead of resolving it. Use when the conversation does not clearly show the customer confirmed the fix, the issue is still happening, or anything looks risky.',
            inputSchema: z.object({
                reason: z.string().min(10).describe('Why this ticket should not be resolved automatically.')
            }),
            execute: async ({ reason }) => {
                gate.flag(reason);
                return { flagged: true };
            }
        })
    };
}
