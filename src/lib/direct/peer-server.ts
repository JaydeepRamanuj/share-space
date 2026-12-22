import { z } from "@/lib/zod";

/**
 * Which PeerJS signalling server the browser uses. Default: the public PeerJS cloud
 * (`https://0.peerjs.com/`). `PEER_SERVER_URL` overrides it (a self-hosted `peer` server,
 * or the local one the e2e tests start). Pure: used by `src/proxy.ts` for the CSP and by
 * `/api/ice` to tell the browser where to connect, so both always agree.
 */

export const DEFAULT_PEER_SERVER_URL = "https://0.peerjs.com/";

export type PeerServerConfig = { host: string; port: number; path: string; secure: boolean };

const urlSchema = z.url({ protocol: /^https?$/ });

export function peerServerConfig(url: string | undefined = undefined): PeerServerConfig {
  const parsed = urlSchema.safeParse(url || DEFAULT_PEER_SERVER_URL);
  const u = new URL(parsed.success ? parsed.data : DEFAULT_PEER_SERVER_URL);
  const secure = u.protocol === "https:";
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : secure ? 443 : 80,
    path: u.pathname || "/",
    secure,
  };
}

/** connect-src entries for the signalling server: its HTTP(S) and WebSocket origins. */
export function peerServerCspSources(cfg: PeerServerConfig): string[] {
  const defaultPort = cfg.secure ? 443 : 80;
  const hostPort = cfg.port === defaultPort ? cfg.host : `${cfg.host}:${cfg.port}`;
  return cfg.secure ? [`https://${hostPort}`, `wss://${hostPort}`] : [`http://${hostPort}`, `ws://${hostPort}`];
}
