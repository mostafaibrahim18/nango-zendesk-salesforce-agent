import fs from 'node:fs';
import path from 'node:path';

// Gives each test file its own throwaway database, so tests never touch data/agent.db.
// Must run BEFORE any backend module is imported (they read config on import).
export function useTestDatabase(name: string): void {
    const rel = `./data/test-${name}.db`;
    const abs = path.resolve(process.cwd(), '..', rel);
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(abs + suffix, { force: true });
    process.env['DATABASE_PATH'] = rel;
}

// Reads the IDs the seed script saved (live tests use the demo tickets).
export function readSeed(): { zendesk: Record<string, { ticketId: number }>; salesforce: Record<string, { caseId: string }> } {
    return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '..', 'data', 'seed.json'), 'utf8'));
}
