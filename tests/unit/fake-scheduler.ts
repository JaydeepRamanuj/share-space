import type { Scheduler } from "@/lib/server/scheduler/types";

/** Records scheduled cleanups instead of running them. */
export class FakeScheduler implements Scheduler {
  readonly jobs: Array<{ roomId: string; at: number; sweep: number }> = [];
  fail = false;

  async scheduleCleanup(roomId: string, at: number, sweep: number) {
    if (this.fail) throw new Error("scheduler down");
    this.jobs.push({ roomId, at, sweep });
  }

  async verifyCallback() {
    return false;
  }
}
