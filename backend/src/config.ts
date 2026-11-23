import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load the .env file from the project root (one level above /backend).
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

const EnvSchema = z.object({
    NANGO_SECRET_KEY: z.string().min(1, 'NANGO_SECRET_KEY is required'),
    NANGO_WEBHOOK_SIGNING_KEY: z.string().min(1, 'NANGO_WEBHOOK_SIGNING_KEY is required'),
    NANGO_HOST: z.string().url().default('https://api.nango.dev'),

    ZENDESK_INTEGRATION_ID: z.string().default('zendesk'),
    SALESFORCE_INTEGRATION_ID: z.string().default('salesforce'),
    ZENDESK_CASE_ID_FIELD_ID: z.coerce.number().int().positive(),

    // Needed from the agent step onwards; optional while we only connect accounts.
    OPENAI_API_KEY: z.string().optional(),
    AGENT_MODEL: z.string().default('gpt-5.4-nano'),
    AGENT_MAX_STEPS: z.coerce.number().int().positive().default(8),
    AGENT_SESSION_TTL: z.string().default('10m'),

    PORT: z.coerce.number().int().positive().default(3000),
    PUBLIC_URL: z.string().optional(),
    DATABASE_PATH: z.string().default('./data/agent.db')
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
    console.error('Invalid configuration in .env:');
    for (const issue of parsed.error.issues) {
        console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
}

export const config = parsed.data;
