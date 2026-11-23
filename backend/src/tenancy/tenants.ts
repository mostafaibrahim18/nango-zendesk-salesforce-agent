// Demo tenants: the customers of our SaaS product.
//
// In a real product the tenant comes from the logged-in user's session.
// Here we keep a fixed list and pick the tenant explicitly, so the demo
// stays runnable without building a login system. The rule that matters is
// the same: the tenant is decided by OUR backend, never by the model or by
// whatever the browser sends.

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
