import "server-only";
import { z } from "@/lib/zod";
import { peerServerConfig, type PeerServerConfig } from "@/lib/direct/peer-server";
import { ConfigError, getEnv, type Env } from "@/lib/env";
import { RATE_LIMITS } from "@/lib/limits";
import { clientIp, enforceRateLimit } from "./ratelimit";
import type { RoomStore } from "./room-store";

/**
 * GET /api/ice (docs/specs/07-direct-transfer.md): the ICE servers and the PeerJS
 * signalling server the browser should use. TURN secrets live only in the server env; the
 * browser gets only per-request credentials that expire after TURN_TTL_SECONDS.
 */

export const DEFAULT_STUN: RTCIceServer = { urls: "stun:stun.l.google.com:19302" };

const iceUrl = z.string().regex(/^(stun|stuns|turn|turns):[^\s]+$/, "ICE URLs start with stun:, stuns:, turn: or turns:");

const iceServerSchema = z
  .object({
    urls: z.union([iceUrl, z.array(iceUrl).min(1)]),
    username: z.string().min(1).optional(),
    credential: z.string().min(1).optional(),
  })
  .strict();

const iceServersSchema = z.array(iceServerSchema).max(10);

export type IceServer = z.infer<typeof iceServerSchema>;

/** The STUN default plus the servers from ICE_SERVERS_JSON. Throws ConfigError (no values) when invalid. */
export function iceServersFromEnv(raw: string | undefined): IceServer[] {
  if (!raw || !raw.trim()) return [DEFAULT_STUN as IceServer];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError("ICE_SERVERS_JSON is not valid JSON");
  }
  const parsed = iceServersSchema.safeParse(data);
  if (!parsed.success) throw new ConfigError("ICE_SERVERS_JSON must be an array of { urls, username?, credential? }");
  return [DEFAULT_STUN as IceServer, ...parsed.data];
}

export type IceConfig = { iceServers: IceServer[]; peer: PeerServerConfig };

/** Lifetime of minted TURN credentials. A PIN lives minutes; an hour covers a long transfer. */
export const TURN_TTL_SECONDS = 3600;
const TURN_TIMEOUT_MS = 3000;

/** Cloudflare's answer: an array (generate-ice-servers) or one object (older generate). Extra keys ignored. */
const cloudflareSchema = z.object({
  iceServers: z.union([
    z.array(z.object({ urls: z.union([z.string(), z.array(z.string())]), username: z.string().optional(), credential: z.string().optional() })),
    z.object({ urls: z.union([z.string(), z.array(z.string())]), username: z.string().optional(), credential: z.string().optional() }),
  ]),
});

/**
 * Keep only URLs the client accepts. Port 53 is dropped: browsers block it and Firefox waits
 * on it until the attempt times out (Cloudflare recommends filtering it).
 */
function cleanServer(s: { urls: string | string[]; username?: string; credential?: string }): IceServer | null {
  const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(
    (u) => iceUrl.safeParse(u).success && !/:53(\?|$)/.test(u),
  );
  if (urls.length === 0) return null;
  return {
    urls,
    ...(s.username ? { username: s.username } : {}),
    ...(s.credential ? { credential: s.credential } : {}),
  };
}

/**
 * Short-lived TURN credentials from Cloudflare (D-058). Returns [] when not configured or when
 * Cloudflare fails, so direct transfer still works peer-to-peer. Logs the status only, never values.
 */
export async function cloudflareTurnServers(env: Env, fetchImpl: typeof fetch = fetch): Promise<IceServer[]> {
  const keyId = env.CLOUDFLARE_TURN_KEY_ID;
  const token = env.CLOUDFLARE_TURN_API_TOKEN;
  if (!keyId || !token) return [];
  try {
    const res = await fetchImpl(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        cache: "no-store",
        signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      console.warn(`Cloudflare TURN credentials failed: HTTP ${res.status}`);
      return [];
    }
    const parsed = cloudflareSchema.safeParse(await res.json());
    if (!parsed.success) {
      console.warn("Cloudflare TURN credentials failed: unexpected response");
      return [];
    }
    const list = Array.isArray(parsed.data.iceServers) ? parsed.data.iceServers : [parsed.data.iceServers];
    return list.map(cleanServer).filter((s): s is IceServer => s !== null);
  } catch {
    console.warn("Cloudflare TURN credentials failed: network error or timeout");
    return [];
  }
}

export async function iceConfig(env: Env = getEnv(), fetchImpl: typeof fetch = fetch): Promise<IceConfig> {
  const base = iceServersFromEnv(env.ICE_SERVERS_JSON);
  const turn = await cloudflareTurnServers(env, fetchImpl);
  return { iceServers: [...base, ...turn], peer: peerServerConfig(env.PEER_SERVER_URL) };
}

/**
 * The store is passed lazily: the request is read first, so at build time Next.js stops
 * prerendering this GET before any driver (which needs runtime env) is created.
 */
export async function getIceConfig(getStore: () => RoomStore, req: Request): Promise<IceConfig> {
  clientIp(req);
  await enforceRateLimit(getStore(), req, "ice", RATE_LIMITS.ice);
  return iceConfig();
}
