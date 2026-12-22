import "server-only";
import type { Scheduler } from "./types";

type Job = (roomId: string, sweep: number) => Promise<void>;

/** In-process setTimeout scheduler for development and tests (D-006). */
export class LocalScheduler implements Scheduler {
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly job: Job = async () => {}) {}

  async scheduleCleanup(roomId: string, at: number, sweep: number): Promise<void> {
    const delay = Math.max(0, at - Date.now());
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.job(roomId, sweep).catch(() => {
        // Never log room ids with errors in a way that could leak; phase 6 adds reporting.
      });
    }, delay);
    timer.unref?.();
    this.timers.add(timer);
  }

  /** Test helper. */
  cancelAll() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
