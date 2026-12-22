/** Delayed cleanup jobs (docs/specs/06-cleanup.md). */
export interface Scheduler {
  /** Run cleanup for `roomId` at `at` (ms since epoch). `sweep` numbers the attempt. */
  scheduleCleanup(roomId: string, at: number, sweep: number): Promise<void>;
  /**
   * Check a `POST /api/cleanup` callback: the signature header and the raw body. Drivers that
   * never call back over HTTP (local) accept nothing.
   */
  verifyCallback(signature: string | null, rawBody: string): Promise<boolean>;
}
