// Demo tenants: the customers of our SaaS product.
//
// In a real product the tenant comes from the logged-in user's session,
// never from a value the browser sends. Here the connect page lets you pick
// one of a fixed list, so the demo stays runnable without a login system;
// the backend still checks the ID against this list. The model never
// chooses the tenant.

export interface Tenant {
    id: string; // stored on every Nango connection as the `organization_id` tag
    name: string;
}

const TENANTS: Record<string, Tenant> = {
    acme: { id: 'acme', name: 'Acme Corp' },
    globex: { id: 'globex', name: 'Globex Inc' } // second tenant, used by the isolation test
};

export function getTenant(id: string | undefined): Tenant | undefined {
    if (!id) return undefined;
    return TENANTS[id];
}

export function listTenants(): Tenant[] {
    return Object.values(TENANTS);
}