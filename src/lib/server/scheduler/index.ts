import "server-only";
import { assertLocalDriverAllowed, ConfigError, getEnv } from "@/lib/env";
import { LocalScheduler } from "./local";
import type { Scheduler } from "./types";

export type { Scheduler } from "./types";

let scheduler: Scheduler | undefined;

export function getScheduler(): Scheduler {
  if (scheduler) return scheduler;
  const env = getEnv();
  if (env.SCHEDULER_DRIVER === "qstash") {
    throw new ConfigError("SCHEDULER_DRIVER=qstash is implemented in phase 6");
  }
  assertLocalDriverAllowed(env, "SCHEDULER_DRIVER=local");
  scheduler = new LocalScheduler();
  return scheduler;
}
