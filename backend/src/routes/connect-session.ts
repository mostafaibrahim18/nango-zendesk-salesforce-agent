import { Router } from 'express';
import { nango } from '../lib/nango.js';
import { config } from '../config.js';
import { getTenant, listTenants } from '../tenancy/tenants.js';

export const connectSessionRouter = Router();

// Lists the demo tenants so the connect page can show a picker.
connectSessionRouter.get('/api/tenants', (_req, res) => {
    res.json(listTenants());
});

// Creates a short-lived Nango Connect session for one tenant.
// The `organization_id` tag is copied onto every connection created with this
// session. Agent sessions later select connections by that same tag.
connectSessionRouter.post('/api/connect-session', async (req, res) => {
    const tenant = getTenant(req.body?.tenantId);
    if (!tenant) {
        res.status(400).json({ error: 'Unknown tenant' });
        return;
    }

    try {
        const { data } = await nango.createConnectSession({
            tags: {
                organization_id: tenant.id,
                organization_name: tenant.name
            },
            allowed_integrations: [config.ZENDESK_INTEGRATION_ID, config.SALESFORCE_INTEGRATION_ID]
        });
        res.json({ sessionToken: data.token });
    } catch (err) {
        console.error('Failed to create connect session', err);
        res.status(502).json({ error: 'Could not create a Nango connect session' });
    }
});

// Shows which providers a tenant has already connected.
connectSessionRouter.get('/api/tenants/:tenantId/connections', async (req, res) => {
    const tenant = getTenant(req.params.tenantId);
    if (!tenant) {
        res.status(404).json({ error: 'Unknown tenant' });
        return;
    }

    try {
        const { connections } = await nango.listConnections({
            tags: { organization_id: tenant.id }
        });
        res.json(
            connections.map((c) => ({
                integrationId: c.provider_config_key,
                connectionId: c.connection_id,
                createdAt: c.created
            }))
        );
    } catch (err) {
        console.error('Failed to list connections', err);
        res.status(502).json({ error: 'Could not list connections' });
    }
});
