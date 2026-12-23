import "server-only";
import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { HttpError } from "./http";
import type { RoomStore } from "./room-store";

/** Best-effort client IP. On Vercel the first x-forwarded-for entry is the client. */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * SHA-256(ip + daily salt) (docs/specs/09-security.md). Raw IPs are never stored.
 * The salt is the UTC date plus the optional IP_HASH_SECRET.
 */
export function hashIp(ip: string, now = Date.now(), secret = getEnv().IP_HASH_SECRET ?? ""): string {
  const day = new Date(now).toISOString().slice(0, 10);
  return createHash("sha256").update(`${ip}|${day}|${secret}`).digest("base64url");
}

/** Throws 429 with Retry-After when the limit is exceeded. */
export async function enforceRateLimit(
  store: RoomStore,
  req: Request,
  action: string,
  { limit, windowMs }: { limit: number; windowMs: number },
  scope = "",
) {
  const key = `${action}:${scope}:${hashIp(clientIp(req))}`;
  const res = await store.rateLimit(key, limit, windowMs);
  if (!res.ok) {
    throw new HttpError("rate_limited", "Slow down a little and try again shortly.", {
      "Retry-After": String(Math.ceil(res.retryAfterMs / 1000)),
    });
  }
}
