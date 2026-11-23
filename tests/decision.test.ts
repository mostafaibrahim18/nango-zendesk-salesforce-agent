// Proves: cheap guards stop work before any model call, and the run outcome is
// derived from what actually succeeded, not from what the model claims.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTestDatabase } from './helpers.js';

useTestDatabase('decision');
const { skipReason } = await import('../backend/src/pipeline/guards.js');
const { PolicyGate } = await import('../backend/src/agent/policy-gate.js');
const { outcomeOf } = await import('../backend/src/agent/decision.js');

const ticket = (overrides: Record<string, unknown> = {}) => ({
    id: '5', status: 'open', subject: 's', description: 'd', priority: 'normal',
    tags: ['nango-demo'], custom_fields: [], created_at: '', updated_at: '', ...overrides
});

test('guards: solved, closed and ai-resolved tickets never reach the model', () => {
    assert.match(skipReason(ticket({ status: 'solved' }))!, /already solved/);
    assert.match(skipReason(ticket({ status: 'closed' }))!, /already closed/);
    assert.match(skipReason(ticket({ tags: ['ai-resolved'] }))!, /ai-resolved/);
    assert.match(skipReason(undefined)!, /not found/);
    assert.equal(skipReason(ticket()), undefined, 'an open ticket is evaluated');
});

const CASE = '500gL00001iwJ8TQAU';
const gate = () => new PolicyGate({ ticketId: 5, caseId: CASE });

test('outcome: both writes succeeded -> resolved', () => {
    const g = gate();
    g.caseUpdated = true;
    g.ticketResolved = true;
    assert.equal(outcomeOf(g), 'resolved');
});

test('outcome: flagged with no writes -> held', () => {
    const g = gate();
    g.flag('customer has not confirmed');
    assert.equal(outcomeOf(g), 'held');
});

test('outcome: Case written but ticket not -> partial (retried)', () => {
    const g = gate();
    g.caseUpdated = true;
    assert.equal(outcomeOf(g), 'partial');
});

test('outcome: nothing happened -> no_decision', () => {
    assert.equal(outcomeOf(gate()), 'no_decision');
});

test('gate: no writes before reading the conversation and the live ticket', () => {
    const g = gate();
    assert.equal(g.check('salesforce__update-case', { case_id: CASE }).allowed, false);
    g.record('zendesk__get-ticket-comments', { comments: [] });
    assert.equal(g.check('salesforce__update-case', { case_id: CASE }).allowed, false, 'still needs the live ticket');
    g.record('zendesk__get-ticket', { status: 'open' });
    assert.equal(g.check('salesforce__update-case', { case_id: CASE }).allowed, true);
});

test('gate: only the linked ticket, Case and Account; unknown tools denied', () => {
    const g = gate();
    assert.equal(g.check('zendesk__get-ticket', { ticket_id: 6 }).allowed, false);
    assert.equal(g.check('salesforce__get-record', { sObject: 'Opportunity', recordId: 'x' }).allowed, false);
    assert.equal(g.check('salesforce__get-record', { sObject: 'Case', recordId: '500OTHER0000000AAA' }).allowed, false);
    assert.equal(g.check('salesforce__delete-record', { sObject: 'Case', recordId: CASE }).allowed, false);
    assert.equal(g.check('salesforce__get-record', { sObject: 'Case', recordId: CASE }).allowed, true);
});

test('gate: the ticket is resolved only after the Case, never twice', () => {
    const g = gate();
    g.record('zendesk__get-ticket-comments', {});
    g.record('zendesk__get-ticket', { status: 'open' });
    assert.equal(g.check('zendesk__resolve-ticket', { ticket_id: 5 }).allowed, false, 'Case first');
    g.record('salesforce__update-case', {});
    assert.equal(g.check('zendesk__resolve-ticket', { ticket_id: 5 }).allowed, true);
    g.record('zendesk__resolve-ticket', {});
    assert.equal(g.check('zendesk__resolve-ticket', { ticket_id: 5 }).allowed, false, 'never twice');
});

test('gate: nothing is written to a ticket someone already solved', () => {
    const g = gate();
    g.record('zendesk__get-ticket-comments', {});
    g.record('zendesk__get-ticket', { status: 'solved' });
    assert.equal(g.check('salesforce__update-case', { case_id: CASE }).allowed, false);
});
