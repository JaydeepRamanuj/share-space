import "server-only";
import { assertLocalDriverAllowed, getEnv } from "@/lib/env";
import { getBlobStore } from "../blob-store";
import { cleanupRoom } from "../cleanup";
import { getRoomStore } from "../room-store";
import { LocalScheduler } from "./local";
import { QStashScheduler } from "./qstash";
import type { Scheduler } from "./types";

export type { Scheduler } from "./types";

let scheduler: Scheduler | undefined;

export function getScheduler(): Scheduler {
  if (scheduler) return scheduler;
  const env = getEnv();
  if (env.SCHEDULER_DRIVER === "qstash") {
    // env validation guarantees these values exist for this driver
    scheduler = new QStashScheduler({
      token: env.QSTASH_TOKEN!,
      currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY!,
      nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY!,
      baseUrl: env.APP_BASE_URL!,
    });
    return scheduler;
  }
  assertLocalDriverAllowed(env, "SCHEDULER_DRIVER=local");
  scheduler = new LocalScheduler(async (roomId) => {
    await cleanupRoom({ store: getRoomStore(), blobs: getBlobStore() }, roomId, "expired");
  });
  return scheduler;
}

/** Test helper: use a specific scheduler. */
export function setSchedulerForTests(s: Scheduler | undefined) {
  scheduler = s;
}
