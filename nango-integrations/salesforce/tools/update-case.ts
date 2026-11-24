import { createTool } from 'nango';
import * as z from 'zod';

// A deliberately narrow write tool. Compare with the catalog `update-record`,
// which can patch any field on any Salesforce object. This tool only touches
// one Case: it sets Status to Closed, then adds an internal CaseComment with
// the resolution.

const API_VERSION = 'v62.0';

// Case record IDs start with the "500" key prefix (15 or 18 characters).
const CASE_ID = /^500[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;

export default createTool({
    description: 'Set a Salesforce Case to Closed and add an internal resolution comment.',
    input: z.object({
        case_id: z.string().regex(CASE_ID, 'Must be a Salesforce Case ID (starts with 500)').describe('The Salesforce Case ID. Example: 500gK00000AbCdEQAV'),
        resolution_note: z
            .string()
            .min(20)
            .max(4000)
            .describe('What resolved the issue, written for the account team reading the Case.')
    }),
    output: z.object({
        case_id: z.string(),
        comment_id: z.string(),
        status: z.literal('Closed')
    }),
    meta: {
        instructions:
            'Use first, before resolving the Zendesk ticket, and only for the Case linked to the ticket you are evaluating.'
    },
    exec: async (nango, trigger) => {
        const { case_id, resolution_note } = trigger.input;

        // 1. Close the Case first. Setting the same status twice is harmless,
        // so this call can retry safely.
        // https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_update_fields.htm
        await nango.patch({
            endpoint: `/services/data/${API_VERSION}/sobjects/Case/${case_id}`,
            data: { Status: 'Closed' },
            retries: 3
        });

        // 2. Then add the resolution as an internal comment, with no automatic retries:
        // creating a record is not idempotent. If the status update above fails, the
        // tool fails before any comment exists, so a later retry can't duplicate it.
        // (One case remains: a comment that was created but whose response was lost.)
        // https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_casecomment.htm
        const comment = await nango.post({
            endpoint: `/services/data/${API_VERSION}/sobjects/CaseComment`,
            data: { ParentId: case_id, CommentBody: resolution_note, IsPublished: false }
        });
        const commentId = z.object({ id: z.string() }).parse(comment.data).id;

        return { case_id, comment_id: commentId, status: 'Closed' as const };
    }
});