// Removes everything the demo created, so the tutorial can be run again from a clean state.
// Touches ONLY demo data:
//   - Zendesk tickets tagged "nango-demo"
//   - Salesforce Accounts named after the demo scenarios, and their Cases
//   - the local database and seed file in /data
// Stop the backend (Ctrl + C) before running this: the database file is in use while it runs.
// Usage (from the project root): npm run reset

import fs from 'node:fs';
import path from 'node:path';
import { nango } from '../backend/src/lib/nango.js';
import { config } from '../backend/src/config.js';
import { getTenantConnection } from '../backend/src/tenancy/connections.js';
import { SCENARIOS } from './seed-data.js';

const TENANT = process.argv[2] ?? 'acme';
const SF_API = '/services/data/v62.0';
const DATA_DIR = path.resolve(process.cwd(), '..', 'data');

async function resetZendesk() {
    const { connectionId } = await getTenantConnection(TENANT, config.ZENDESK_INTEGRATION_ID);
    const base = { providerConfigKey: config.ZENDESK_INTEGRATION_ID, connectionId };

    const ids: number[] = [];
    let url: string | null = '/api/v2/tickets.json?per_page=100';
    while (url) {
        const res = await nango.get({ ...base, endpoint: url });
        const page = res.data as { tickets: { id: number; tags: string[] }[]; next_page: string | null };
        ids.push(...page.tickets.filter((t) => t.tags.includes('nango-demo')).map((t) => t.id));
        url = page.next_page ? new URL(page.next_page).pathname + new URL(page.next_page).search : null;
    }

    for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        await nango.delete({ ...base, endpoint: `/api/v2/tickets/destroy_many.json?ids=${batch.join(',')}` });
    }
    console.log(`Zendesk: deleted ${ids.length} demo ticket(s)${ids.length ? ` (#${ids.join(', #')})` : ''}`);
}

async function resetSalesforce() {
    const { connectionId } = await getTenantConnection(TENANT, config.SALESFORCE_INTEGRATION_ID);
    const base = { providerConfigKey: config.SALESFORCE_INTEGRATION_ID, connectionId };

    const names = SCENARIOS.map((s) => `'${s.account.replace(/'/g, "\\'")}'`).join(',');
    const query = async (soql: string) => {
        const res = await nango.get({ ...base, endpoint: `${SF_API}/query`, params: { q: soql } });
        return (res.data as { records: { Id: string }[] }).records.map((r) => r.Id);
    };

    const accountIds = await query(`SELECT Id FROM Account WHERE Name IN (${names})`);
    const caseIds = accountIds.length
        ? await query(`SELECT Id FROM Case WHERE AccountId IN (${accountIds.map((id) => `'${id}'`).join(',')})`)
        : [];

    for (const id of caseIds) await nango.delete({ ...base, endpoint: `${SF_API}/sobjects/Case/${id}` });
    for (const id of accountIds) await nango.delete({ ...base, endpoint: `${SF_API}/sobjects/Account/${id}` });
    console.log(`Salesforce: deleted ${caseIds.length} demo Case(s) and ${accountIds.length} Account(s)`);
}

function resetLocal() {
    let removed = 0;
    if (fs.existsSync(DATA_DIR)) {
        for (const file of fs.readdirSync(DATA_DIR)) {
            if (file.startsWith('agent.db') || file === 'seed.json') {
                fs.rmSync(path.join(DATA_DIR, file));
                removed++;
            }
        }
    }
    console.log(`Local: removed ${removed} file(s) from data/`);
}

async function main() {
    await resetZendesk();
    await resetSalesforce();
    resetLocal();
    console.log('\nDone. Next: start the backend (npm run dev), wait for "baseline cursor saved", then run npm run seed.');
}

main().catch((err) => {
    if (err?.code === 'EBUSY' || err?.code === 'EPERM') {
        console.error('The database file is in use. Stop the backend (Ctrl + C) and run reset again.');
    } else {
        console.error(err?.response?.data ?? err);
    }
    process.exit(1);
});
