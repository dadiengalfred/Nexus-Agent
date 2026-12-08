import type { Logger } from "@repo/runtime";

export interface ScheduledJob {
  name: string;
  intervalMs: number;
  run: (signal: AbortSignal) => Promise<void>;
}

/**
 * Runs each job immediately and then every `intervalMs`, measured from the end
 * of the previous run so a slow run never overlaps the next. A failing run is
 * logged and the schedule continues. Resolves once `signal` aborts and every
 * in-flight run has settled.
 */
export async function runJobs(
  jobs: ScheduledJob[],
  logger: Logger,
  signal: AbortSignal,
): Promise<void> {
  await Promise.all(jobs.map((job) => loop(job, logger.child({ job: job.name }), signal)));
}

async function loop(job: ScheduledJob, logger: Logger, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    const started = Date.now();
    try {
      await job.run(signal);
      logger.debug({ durationMs: Date.now() - started }, "job completed");
    } catch (error) {
      if (signal.aborted) break;
      logger.error({ err: error, durationMs: Date.now() - started }, "job failed");
    }
    await wait(job.intervalMs, signal);
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}
