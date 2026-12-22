import "server-only";
import { z } from "@/lib/zod";
import { peerServerConfig, type PeerServerConfig } from "@/lib/direct/peer-server";
import { ConfigError, getEnv, type Env } from "@/lib/env";
import { RATE_LIMITS } from "@/lib/limits";
import { clientIp, enforceRateLimit } from "./ratelimit";
import type { RoomStore } from "./room-store";

/**
 * GET /api/ice (docs/specs/07-direct-transfer.md): the ICE servers and the PeerJS
 * signalling server the browser should use. TURN credentials live only in the server env.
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

export function iceConfig(env: Env = getEnv()): IceConfig {
  return { iceServers: iceServersFromEnv(env.ICE_SERVERS_JSON), peer: peerServerConfig(env.PEER_SERVER_URL) };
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
