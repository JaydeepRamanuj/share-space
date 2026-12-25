"use client";

import { z } from "@/lib/zod";
import type { PeerFactory, PeerLike } from "./connection";

/**
 * Browser-only: fetches `/api/ice` and builds a PeerJS factory with that config.
 * PeerJS is loaded on demand so it never runs during server rendering.
 */

const iceConfigSchema = z.object({
  iceServers: z.array(
    z.object({
      urls: z.union([z.string(), z.array(z.string())]),
      username: z.string().optional(),
      credential: z.string().optional(),
    }),
  ),
  peer: z.object({ host: z.string(), port: z.number().int(), path: z.string(), secure: z.boolean() }),
});

export async function createPeerFactory(): Promise<PeerFactory> {
  const res = await fetch("/api/ice", { cache: "no-store" });
  if (!res.ok) throw new Error(`ice ${res.status}`);
  const cfg = iceConfigSchema.parse(await res.json());
  const { Peer } = await import("peerjs");
  return (id, { localOnly = false } = {}) => {
    // PeerJS uses `config` as given, so an empty list really means no STUN and no TURN.
    const options = { ...cfg.peer, config: { iceServers: localOnly ? [] : cfg.iceServers }, debug: 0 };
    const peer = id ? new Peer(id, options) : new Peer(options);
    // PeerJS's EventEmitter typings are generic; the runtime object matches PeerLike.
    return peer as unknown as PeerLike;
  };
}
