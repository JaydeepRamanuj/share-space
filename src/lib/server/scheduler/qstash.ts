import "server-only";
import { Client, Receiver } from "@upstash/qstash";
import type { Scheduler } from "./types";

export type QStashConfig = {
  token: string;
  currentSigningKey: string;
  nextSigningKey: string;
  /** Public origin of the app, e.g. https://share-space.app. The callback URL is built from it. */
  baseUrl: string;
};

/** Body of a cleanup callback. */
export type CleanupPayload = { roomId: string; sweep: number };

/** Path of the callback route. */
export const CLEANUP_PATH = "/api/cleanup";

/**
 * QStash driver (production): one delayed message per sweep, delivered with retries to
 * `POST /api/cleanup`, which verifies the `Upstash-Signature` header against the raw body.
 */
export class QStashScheduler implements Scheduler {
  private readonly receiver: Receiver;
  private readonly client: Pick<Client, "publishJSON">;

  constructor(
    private readonly config: QStashConfig,
    client?: Pick<Client, "publishJSON">,
  ) {
    this.client = client ?? new Client({ token: config.token });
    this.receiver = new Receiver({
      currentSigningKey: config.currentSigningKey,
      nextSigningKey: config.nextSigningKey,
      // Never accept the local QStash dev server's keys, whatever QSTASH_DEV says.
      devMode: false,
    });
  }

  get callbackUrl() {
    return new URL(CLEANUP_PATH, this.config.baseUrl).toString();
  }

  async scheduleCleanup(roomId: string, at: number, sweep: number): Promise<void> {
    const body: CleanupPayload = { roomId, sweep };
    await this.client.publishJSON({
      url: this.callbackUrl,
      body,
      notBefore: Math.ceil(at / 1000),
      retries: 3,
      // The time is part of the id: an extended room schedules new sweeps for the same room.
      deduplicationId: `cleanup-${roomId}-${sweep}-${at}`,
    });
  }

  /**
   * The URL is checked too, so a signature made for another endpoint of the account is refused.
   * A valid signature can be replayed for 5 minutes; that is harmless because cleanup is
   * idempotent and never touches a live room.
   */
  async verifyCallback(signature: string | null, rawBody: string): Promise<boolean> {
    if (!signature) return false;
    try {
      return await this.receiver.verify({ signature, body: rawBody, url: this.callbackUrl });
    } catch {
      return false;
    }
  }
}
