// Creates the demo Accounts and Cases in the tenant's Salesforce org,
// through the tenant's Nango connection (Nango proxy: no Salesforce credentials here).
// Usage (from the project root): npm run seed

import fs from 'node:fs';
import path from 'node:path';
import { nango } from '../backend/src/lib/nango.js';
import { config } from '../backend/src/config.js';
import { getTenantConnection } from '../backend/src/tenancy/connections.js';
import { SCENARIOS } from './seed-data.js';

const TENANT = process.argv[2] ?? 'acme';
const API = '/services/data/v62.0';
const OUT = path.resolve(process.cwd(), '..', 'data', 'seed.json');

async function main() {
    const { connectionId } = await getTenantConnection(TENANT, config.SALESFORCE_INTEGRATION_ID);
    const base = { providerConfigKey: config.SALESFORCE_INTEGRATION_ID, connectionId };

    const seeded: Record<string, { accountId: string; caseId: string }> = {};

    for (const s of SCENARIOS) {
        const account = await nango.post({ ...base, endpoint: `${API}/sobjects/Account`, data: { Name: s.account } });
        const accountId = (account.data as { id: string }).id;

        const sfCase = await nango.post({
            ...base,
            endpoint: `${API}/sobjects/Case`,
            data: {
                AccountId: accountId,
                Subject: s.subject,
                Description: s.conversation[0]!.body,
                Status: s.caseStatus,
                Priority: s.casePriority,
                Origin: 'Web'
            }
        });
        const caseId = (sfCase.data as { id: string }).id;

        seeded[s.key] = { accountId, caseId };
        console.log(`Salesforce: ${s.account} -> Case ${caseId} (${s.caseStatus})`);
    }

    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ tenant: TENANT, salesforce: seeded }, null, 2));
    console.log(`Saved IDs to ${OUT}`);
}

main().catch((err) => {
    console.error(err?.response?.data ?? err);
    process.exit(1);
});
