import express, { Router } from 'express';
import { nango } from '../lib/nango.js';
import { config } from '../config.js';
import { getConnectionTenant } from '../tenancy/connections.js';
import { ingestTicketChanges } from '../pipeline/ingest.js';

export const nangoWebhookRouter = Router();

interface SyncWebhook {
    type: string;
    connectionId: string;
    providerConfigKey: string;
    syncName: string;
    model: string;
    success: boolean;
}

// Nango calls this when a sync run finishes.
// The raw body is needed: the HMAC signature is computed over the exact bytes Nango sent.
nangoWebhookRouter.post('/webhooks/nango', express.raw({ type: '*/*' }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';

    if (!nango.verifyIncomingWebhookRequest(rawBody, req.headers)) {
        console.warn('[webhook] rejected: invalid signature');
        res.sendStatus(401);
        return;
    }

    const payload = JSON.parse(rawBody) as SyncWebhook;

    // We only act on successful Zendesk ticket syncs. Everything else is acknowledged and ignored.
    const relevant =
        payload.type === 'sync' &&
        payload.success &&
        payload.providerConfigKey === config.ZENDESK_INTEGRATION_ID &&
        payload.model === 'Ticket';
    if (!relevant) {
        res.sendStatus(200);
        return;
    }

    try {
        // Which customer does this connection belong to? Decided by our tags, not by the payload.
        const tenantId = await getConnectionTenant(payload.providerConfigKey, payload.connectionId);
        if (!tenantId) {
            console.warn(`[webhook] connection ${payload.connectionId} has no organization_id tag; ignored`);
            res.sendStatus(200);
            return;
        }

        const result = await ingestTicketChanges(tenantId, payload.connectionId);
        if (result.isBaseline) {
            console.log(`[webhook] ${tenantId}: baseline cursor saved, no jobs queued`);
        } else if (result.changed > 0) {
            console.log(`[webhook] ${tenantId}: ${result.changed} changed ticket(s), ${result.queued} new job(s)`);
        }
        // Reply only after jobs are stored, so an acknowledged event is never lost.
        res.sendStatus(200);
    } catch (err) {
        console.error('[webhook] failed to ingest changes', err);
        res.sendStatus(500); // Nango retries
    }
});
