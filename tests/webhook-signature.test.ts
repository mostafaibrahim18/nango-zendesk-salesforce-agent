// Proves: only webhooks signed by Nango are accepted; forged or tampered ones are rejected.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { useTestDatabase } from './helpers.js';

useTestDatabase('webhook');
const { createApp } = await import('../backend/src/app.js');
const { config } = await import('../backend/src/config.js');

let server: Server;
let url: string;

before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as { port: number };
    url = `http://localhost:${port}/webhooks/nango`;
});
after(() => server.close());

const sign = (body: string, key = config.NANGO_WEBHOOK_SIGNING_KEY) =>
    crypto.createHmac('sha256', key).update(body).digest('hex');

const post = (body: string, signature?: string) =>
    fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(signature && { 'X-Nango-Hmac-Sha256': signature }) },
        body
    });

// An event the app acknowledges and ignores, so a 200 proves the signature passed.
const harmless = JSON.stringify({ type: 'auth', connectionId: 'test' });

test('accepts a webhook signed with the signing key', async () => {
    assert.equal((await post(harmless, sign(harmless))).status, 200);
});

test('rejects a webhook with no signature', async () => {
    assert.equal((await post(harmless)).status, 401);
});

test('rejects a webhook signed with the wrong key', async () => {
    assert.equal((await post(harmless, sign(harmless, 'not-the-real-key'))).status, 401);
});

test('rejects a webhook whose body was changed after signing', async () => {
    const tampered = JSON.stringify({ type: 'sync', success: true, providerConfigKey: 'zendesk', model: 'Ticket', connectionId: 'x' });
    assert.equal((await post(tampered, sign(harmless))).status, 401);
});
