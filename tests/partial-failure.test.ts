// Proves: if the process dies after the Salesforce write but before the Zendesk
// write, the retry finishes the job without writing the Case a second time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTestDatabase } from './helpers.js';

useTestDatabase('partial');
const { markWrite, hasWrite } = await import('../backend/src/store/jobs.js');
const { PolicyGate } = await import('../backend/src/agent/policy-gate.js');

const CASE = '500gL00001iwJ8TQAU';
const JOB = 7;

test('the Case write is saved the moment it succeeds', () => {
    const run1 = new PolicyGate({ ticketId: 5, caseId: CASE, onWrite: (w) => markWrite(JOB, w) });
    run1.record('zendesk__get-ticket-comments', {});
    run1.record('zendesk__get-ticket', { status: 'open' });
    assert.equal(run1.check('salesforce__update-case', { case_id: CASE }).allowed, true);
    run1.record('salesforce__update-case', {});
    // ...the process crashes here, before resolve-ticket...
    assert.equal(hasWrite(JOB, 'case_updated'), true);
    assert.equal(hasWrite(JOB, 'ticket_resolved'), false);
});

test('the retry skips the Case and only resolves the ticket', () => {
    const run2 = new PolicyGate({ ticketId: 5, caseId: CASE, caseAlreadyUpdated: hasWrite(JOB, 'case_updated') });
    run2.record('zendesk__get-ticket-comments', {});
    run2.record('zendesk__get-ticket', { status: 'open' });
    const again = run2.check('salesforce__update-case', { case_id: CASE });
    assert.equal(again.allowed, false, 'the Case is not written twice');
    assert.equal(run2.check('zendesk__resolve-ticket', { ticket_id: 5 }).allowed, true);
});
