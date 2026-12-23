import "server-only";
import { z } from "@/lib/zod";
import { DURATION, RATE_LIMITS, type DurationBounds } from "./limits";

/**
 * Server environment (docs/specs/01-architecture.md). Validated lazily, on first use,
 * so `next build` does not need runtime secrets. Nothing here is exposed to the browser.
 */

const flag = z
  .enum(["0", "1", "true", "false", ""])
  .optional()
  .transform((v) => v === "1" || v === "true");

const positiveInt = z.coerce.number().int().positive();

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    STORAGE_DRIVER: z.enum(["upstash", "memory"]).default("memory"),
    BLOB_DRIVER: z.enum(["cloudinary", "local"]).default("local"),
    SCHEDULER_DRIVER: z.enum(["qstash", "local"]).default("local"),

    UPSTASH_REDIS_REST_URL: z.url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),

    CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
    CLOUDINARY_API_KEY: z.string().min(1).optional(),
    CLOUDINARY_API_SECRET: z.string().min(1).optional(),

    QSTASH_TOKEN: z.string().min(1).optional(),
    QSTASH_CURRENT_SIGNING_KEY: z.string().min(1).optional(),
    QSTASH_NEXT_SIGNING_KEY: z.string().min(1).optional(),

    APP_BASE_URL: z.url().optional(),
    ROOM_MAX_MINUTES: positiveInt.max(DURATION.maxMinutesCeiling).optional(),
    /** Extra ICE servers (TURN) as a JSON array; validated by `src/lib/server/ice.ts`. */
    ICE_SERVERS_JSON: z.string().optional(),
    /** Cloudflare TURN key (D-058): `/api/ice` mints short-lived TURN credentials with it. Both or neither. */
    CLOUDFLARE_TURN_KEY_ID: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "letters, digits, _ or - only").optional(),
    CLOUDFLARE_TURN_API_TOKEN: z.string().min(1).optional(),
    /** PeerJS signalling server, e.g. `https://peer.example.com/`. Default: the public PeerJS cloud. */
    PEER_SERVER_URL: z.url({ protocol: /^https?$/ }).optional(),

    /** Allows 1-minute rooms for testing expiry. Ignored on Vercel production. */
    DEV_ALLOW_SHORT_ROOMS: flag,
    /** Lets e2e tests run `next start` with local drivers. Refused on Vercel (D-012). */
    E2E_LOCAL_DRIVERS: flag,
    /** Optional extra secret mixed into the daily IP hash used for rate limits. */
    IP_HASH_SECRET: z.string().optional(),
    RATE_LIMIT_ROOM_CREATE: positiveInt.optional(),

    VERCEL: z.string().optional(),
    VERCEL_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.CLOUDFLARE_TURN_KEY_ID) !== Boolean(env.CLOUDFLARE_TURN_API_TOKEN)) {
      ctx.addIssue({ code: "custom", message: "Set both CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN, or neither" });
    }
    if (env.STORAGE_DRIVER === "upstash" && (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({
        code: "custom",
        message: "STORAGE_DRIVER=upstash needs UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN",
      });
    }
    if (
      env.BLOB_DRIVER === "cloudinary" &&
      (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET)
    ) {
      ctx.addIssue({ code: "custom", message: "BLOB_DRIVER=cloudinary needs the CLOUDINARY_* variables" });
    }
    if (
      env.SCHEDULER_DRIVER === "qstash" &&
      (!env.QSTASH_TOKEN || !env.QSTASH_CURRENT_SIGNING_KEY || !env.QSTASH_NEXT_SIGNING_KEY)
    ) {
      ctx.addIssue({ code: "custom", message: "SCHEDULER_DRIVER=qstash needs the QSTASH_* variables" });
    }
    if (env.SCHEDULER_DRIVER === "qstash" && !env.APP_BASE_URL) {
      ctx.addIssue({ code: "custom", message: "SCHEDULER_DRIVER=qstash needs APP_BASE_URL (the cleanup callback URL)" });
    }
  });

export type Env = z.infer<typeof schema>;

/** Misconfiguration. Messages contain variable and driver names only, never values. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

let cached: Env | undefined;

/** Parse an env object. Exported for tests; app code uses `getEnv()`. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Only variable names and rule messages, never values.
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`);
    throw new ConfigError(`Invalid environment:\n- ${issues.join("\n- ")}`);
  }
  return result.data;
}

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper: forget the cached env. */
export function resetEnvCache() {
  cached = undefined;
}

/**
 * Local drivers must never run in production (docs/specs/01-architecture.md).
 * The only exception is e2e tests against `next start` on a developer/CI machine.
 */
export function assertLocalDriverAllowed(env: Env, driver: string) {
  if (env.NODE_ENV !== "production") return;
  if (env.E2E_LOCAL_DRIVERS && !env.VERCEL) return;
  throw new ConfigError(
    `${driver} is a local development driver and cannot run in production. Configure the production driver.`,
  );
}

/**
 * Checked once at server start (src/instrumentation.ts): a production server refuses to
 * start with a local driver, instead of failing on the first request. Throws ConfigError
 * naming the drivers to change. Reading the env also validates it (missing credentials).
 */
export function assertProductionConfig(env: Env = getEnv()) {
  if (env.NODE_ENV !== "production") return;
  if (env.E2E_LOCAL_DRIVERS && !env.VERCEL) return;
  const local = [
    env.STORAGE_DRIVER === "memory" && "STORAGE_DRIVER=memory (use upstash)",
    env.BLOB_DRIVER === "local" && "BLOB_DRIVER=local (use cloudinary)",
    env.SCHEDULER_DRIVER === "local" && "SCHEDULER_DRIVER=local (use qstash)",
  ].filter((v): v is string => Boolean(v));
  if (local.length > 0) {
    throw new ConfigError(
      `Production needs the real drivers. Change:\n- ${local.join("\n- ")}\nSee README.md, "Deploy".`,
    );
  }
}

export function getDurationBounds(env: Env = getEnv()): DurationBounds {
  const max = env.ROOM_MAX_MINUTES ?? DURATION.defaultMaxMinutes;
  const shortAllowed = env.DEV_ALLOW_SHORT_ROOMS && env.VERCEL_ENV !== "production";
  return { min: shortAllowed ? DURATION.devMinMinutes : DURATION.customMinMinutes, max };
}

export function getRoomCreateLimit(env: Env = getEnv()) {
  return { ...RATE_LIMITS.roomCreate, limit: env.RATE_LIMIT_ROOM_CREATE ?? RATE_LIMITS.roomCreate.limit };
}
