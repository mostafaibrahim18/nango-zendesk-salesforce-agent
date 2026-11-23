import { nango } from '../lib/nango.js';

export interface TenantConnection {
    integrationId: string;
    connectionId: string;
}

// Finds the one connection a tenant has for an integration, using the
// `organization_id` tag that the connect session stamped on it.
// Zero or several matches is an error: we never guess which account to use.
export async function getTenantConnection(tenantId: string, integrationId: string): Promise<TenantConnection> {
    const { connections } = await nango.listConnections({
        integrationId,
        tags: { organization_id: tenantId }
    });

    if (connections.length === 0) {
        throw new Error(`Tenant "${tenantId}" has no ${integrationId} connection. Connect it at /connect.html first.`);
    }
    if (connections.length > 1) {
        throw new Error(`Tenant "${tenantId}" has ${connections.length} ${integrationId} connections; expected exactly one.`);
    }

    const [connection] = connections;
    return { integrationId, connectionId: connection!.connection_id };
}

// Reverse lookup used by the webhook: which tenant owns this connection?
export async function getConnectionTenant(integrationId: string, connectionId: string): Promise<string | undefined> {
    const { connections } = await nango.listConnections({ integrationId, connectionId });
    const tags = connections[0]?.tags as Record<string, string> | undefined;
    return tags?.['organization_id'];
}
