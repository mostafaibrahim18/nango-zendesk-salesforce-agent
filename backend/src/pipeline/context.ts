import { nango } from '../lib/nango.js';
import { config } from '../config.js';

export interface SyncedTicket {
    id: string;
    status: string;
    subject: string;
    description: string;
    priority: string;
    tags: string[];
    custom_fields: { id: number; value: string | null }[];
    created_at: string;
    updated_at: string;
}

// Reads one ticket from Nango's records cache (filled by our `tickets` sync).
export async function getSyncedTicket(connectionId: string, ticketId: string): Promise<SyncedTicket | undefined> {
    const { records } = await nango.listRecords<SyncedTicket>({
        providerConfigKey: config.ZENDESK_INTEGRATION_ID,
        connectionId,
        model: 'Ticket',
        ids: [ticketId]
    });
    return records[0];
}

// The Salesforce Case ID stored in the ticket's "Salesforce Case ID" custom field.
export function getLinkedCaseId(ticket: SyncedTicket): string | undefined {
    const field = ticket.custom_fields.find((f) => f.id === config.ZENDESK_CASE_ID_FIELD_ID);
    return field?.value?.trim() || undefined;
}

export interface SyncedCase {
    id: string;
    status?: string;
    priority?: string;
    subject?: string;
    account_id?: string;
    is_closed?: boolean;
    is_escalated?: boolean;
}

// Reads one Case from Nango's records cache (filled by the catalog `cases` sync).
// May be missing if the sync hasn't run since the Case was created; the agent
// can still read it live with get-record.
export async function getSyncedCase(connectionId: string, caseId: string): Promise<SyncedCase | undefined> {
    const { records } = await nango.listRecords<SyncedCase>({
        providerConfigKey: config.SALESFORCE_INTEGRATION_ID,
        connectionId,
        model: 'Case',
        ids: [caseId]
    });
    return records[0];
}
