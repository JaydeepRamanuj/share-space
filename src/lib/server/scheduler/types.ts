/**
 * Delayed cleanup jobs (docs/specs/06-cleanup.md). Phase 1 defines the interface only;
 * the cleanup callback and QStash driver arrive in phase 6.
 */
export interface Scheduler {
  /** Run cleanup for `roomId` at `at` (ms since epoch). `sweep` numbers the attempt. */
  scheduleCleanup(roomId: string, at: number, sweep: number): Promise<void>;
}
