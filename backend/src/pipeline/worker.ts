import { claimNextJob, finishJob, requeueJob } from '../store/jobs.js';
import { processTicket } from './process-ticket.js';

const POLL_MS = 2000;
const MAX_ATTEMPTS = 3;

// Takes queued jobs one at a time. Runs inside the backend process;
// because jobs live in SQLite, nothing is lost if the process restarts.
export function startWorker(): void {
    let busy = false;
    setInterval(async () => {
        if (busy) return;
        const job = claimNextJob();
        if (!job) return;

        busy = true;
        try {
            const result = await processTicket(job);
            if (result.status === 'retry' && job.attempts < MAX_ATTEMPTS) {
                requeueJob(job.id, result.note);
                console.log(`[worker] job ${job.id} (ticket #${job.ticket_id}): partial, will retry - ${result.note}`);
            } else {
                const status = result.status === 'retry' ? 'failed' : result.status;
                finishJob(job.id, status, result.note);
                console.log(`[worker] job ${job.id} (ticket #${job.ticket_id}): ${status} - ${result.note}`);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            finishJob(job.id, 'failed', message);
            console.error(`[worker] job ${job.id} failed:`, message);
        } finally {
            busy = false;
        }
    }, POLL_MS);
}
