import { config } from '../config.js';
import type { Job } from '../store/jobs.js';
import { saveRun } from '../store/runs.js';
import { hasWrite, markWrite } from '../store/jobs.js';
import { getTenantConnection } from '../tenancy/connections.js';
import { getLinkedCaseId, getSyncedCase, getSyncedTicket } from './context.js';
import { skipReason } from './guards.js';
import { runAgent } from '../agent/run-agent.js';
import { buildRunPrompt } from '../agent/prompt.js';

export interface ProcessResult {
    status: 'done' | 'skipped' | 'failed' | 'retry';
    note: string;
}

// One run, end to end: guards -> context -> agent (behind the policy gate) -> audit record.
export async function processTicket(job: Job): Promise<ProcessResult> {
    const base = { jobId: job.id, tenantId: job.tenant_id, ticketId: job.ticket_id };

    // 1. Deterministic checks first: no model call for tickets that are already done.
    const ticket = await getSyncedTicket(job.connection_id, job.ticket_id);
    const reason = skipReason(ticket);
    if (reason) {
        saveRun({ ...base, outcome: 'skipped', error: reason });
        return { status: 'skipped', note: reason };
    }

    // 2. The ticket must name its Case. No link, no guessing.
    const caseId = getLinkedCaseId(ticket!);
    if (!caseId) {
        const note = 'no Salesforce Case ID on the ticket';
        saveRun({ ...base, outcome: 'skipped', error: note });
        return { status: 'skipped', note };
    }

    // 3. Synced context for the prompt (the agent re-reads live before writing).
    const sf = await getTenantConnection(job.tenant_id, config.SALESFORCE_INTEGRATION_ID);
    const sfCase = await getSyncedCase(sf.connectionId, caseId);
    const caseAlreadyUpdated = hasWrite(job.id, 'case_updated');

    // 4. The agent.
    const started = Date.now();
    try {
        const run = await runAgent(
            job.tenant_id,
            {
                ticketId: Number(job.ticket_id),
                caseId,
                ...(sfCase?.account_id && { accountId: sfCase.account_id }),
                caseAlreadyUpdated,
                onWrite: (write) => markWrite(job.id, write)
            },
            buildRunPrompt(ticket!, caseId, sfCase, caseAlreadyUpdated)
        );

        saveRun({
            ...base,
            caseId,
            outcome: run.outcome,
            caseUpdated: run.gate.caseUpdated,
            ticketResolved: run.gate.ticketResolved,
            flaggedReason: run.flaggedReason,
            model: config.AGENT_MODEL,
            steps: run.steps,
            inputTokens: run.usage.inputTokens,
            outputTokens: run.usage.outputTokens,
            durationMs: Date.now() - started,
            toolCalls: run.toolCalls,
            gateEvents: run.gate.events,
            sessionTools: run.sessionTools,
            finalText: run.finalText
        });

        const blocked = run.toolCalls.filter((c) => c.blocked).length;
        const summary = `${run.outcome}${run.flaggedReason ? ` (${run.flaggedReason})` : ''} | ${run.steps} steps, ${run.toolCalls.length} tool calls, ${blocked} blocked`;

        // Case written but ticket not: retry, and the retry skips the Case write.
        if (run.outcome === 'partial') return { status: 'retry', note: summary };
        return { status: 'done', note: summary };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        saveRun({ ...base, caseId, outcome: 'error', durationMs: Date.now() - started, error: message });
        throw err;
    }
}
