import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { connectSessionRouter } from './routes/connect-session.js';
import { nangoWebhookRouter } from './routes/nango-webhook.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// The HTTP app, without starting a server or the worker (tests reuse it).
export function createApp() {
    const app = express();

    // The webhook route reads the raw body itself (needed for signature checks),
    // so it is mounted before any JSON parser.
    app.use(nangoWebhookRouter);

    app.use('/api', express.json());
    app.use(connectSessionRouter);
    app.use(express.static(path.resolve(here, '../public')));
    return app;
}
