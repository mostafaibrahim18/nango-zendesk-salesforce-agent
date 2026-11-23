// Proves: the same ticket change, delivered twice, produces exactly one job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTestDatabase } from './helpers.js';

useTestDatabase('idempotency');
const { enqueueJob, claimNextJob } = await import('../backend/src/store/jobs.js');

const change = { tenantId: 'acme', connectionId: 'conn-1', ticketId: '42', ticketUpdatedAt: '2026-11-23T10:00:00Z' };

test('a duplicate change is ignored', () => {
    assert.equal(enqueueJob(change), true, 'first delivery creates a job');
    assert.equal(enqueueJob(change), false, 'second delivery is a duplicate');
});

test('only one job exists for that change', () => {
    const first = claimNextJob();
    assert.equal(first?.ticket_id, '42');
    assert.equal(claimNextJob(), undefined, 'no second job to claim');
});

test('a newer change to the same ticket is a new job', () => {
    assert.equal(enqueueJob({ ...change, ticketUpdatedAt: '2026-11-23T10:05:00Z' }), true);
});

test('the same ticket ID for a different tenant is a different job', () => {
    assert.equal(enqueueJob({ ...change, tenantId: 'globex' }), true);
});
