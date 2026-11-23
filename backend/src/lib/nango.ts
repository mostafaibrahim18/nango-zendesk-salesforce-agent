import { Nango } from '@nangohq/node';
import { config } from '../config.js';

// One server-side Nango client for the whole backend.
// The secret key never leaves the backend; the model never sees it.
export const nango = new Nango({
    secretKey: config.NANGO_SECRET_KEY,
    host: config.NANGO_HOST,
    // On newer Nango environments the webhook signing key differs from the API key.
    webhookSigningKey: config.NANGO_WEBHOOK_SIGNING_KEY
});
