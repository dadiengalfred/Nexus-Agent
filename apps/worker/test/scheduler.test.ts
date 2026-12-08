import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { runJobs } from "../src/scheduler.ts";

const logger = pino({ level: "silent" });

describe("runJobs", () => {
  it("runs repeatedly, survives failures and stops on abort", async () => {
    const controller = new AbortController();
    let runs = 0;
    const done = runJobs(
      [
        {
          name: "flaky",
          intervalMs: 1,
          run: async () => {
            runs++;
            if (runs === 2) throw new Error("boom");
            if (runs === 4) controller.abort();
          },
        },
      ],
      logger,
      controller.signal,
    );

    await done;
    expect(runs).toBe(4);
  });

  it("never overlaps runs of the same job", async () => {
    const controller = new AbortController();
    let active = 0;
    let maxActive = 0;
    let runs = 0;
    await runJobs(
      [
        {
          name: "slow",
          intervalMs: 0,
          run: async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active--;
            if (++runs === 3) controller.abort();
          },
        },
      ],
      logger,
      controller.signal,
    );
    expect(maxActive).toBe(1);
  });

  it("returns immediately when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    let ran = false;
    await runJobs(
      [
        {
          name: "x",
          intervalMs: 1000,
          run: async () => {
            ran = true;
          },
        },
      ],
      logger,
      controller.signal,
    );
    expect(ran).toBe(false);
  });
});
