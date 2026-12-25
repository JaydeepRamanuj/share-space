import { z } from "@/lib/zod";
import { KB, LIMITS, MB } from "@/lib/limits";
import { CONNECTION_PATHS } from "./path";

/**
 * Direct transfer wire protocol (docs/specs/07-direct-transfer.md). JSON control messages
 * travel as strings and file bytes as binary chunks on one ordered, reliable data channel.
 * Shared by host and guest; every incoming message is validated here.
 */

export const DIRECT = {
  /** PINs are valid this long, then the host picks a new one. */
  pinTtlMs: 2 * 60 * 1000,
  /** Host retries this many PINs when the signalling server says the id is taken. */
  maxPinAttempts: 5,
  /** The data channel must open within this time, or we show the "couldn't connect" message. */
  connectTimeoutMs: 15_000,
  chunkBytes: 16 * KB,
  /** Text up to this size travels inside the offer; longer text is sent as chunks. */
  inlineTextBytes: 64 * KB,
  /** Over the internet only: on a local path files have no size limit (D-059). */
  maxFileBytes: LIMITS.maxFileBytes,
  maxTextBytes: LIMITS.maxTextPlaintextBytes,
  /** Files are read, hashed, stored and acknowledged in pieces of this size (spec 13 §13.4). */
  segmentBytes: 4 * MB,
  /** The sender keeps at most this much that the receiver hasn't stored yet. */
  windowBytes: 16 * MB,
  /** Received files stay in memory up to this total per session, then go to disk. */
  memoryBytes: 50 * MB,
  /** "Same Wi-Fi only": how long the path may stay unknown before the connection is refused. */
  localPathTimeoutMs: 5_000,
  bufferedLowThreshold: 1 * MB,
  bufferedHighWater: 4 * MB,
} as const;

const PEER_PREFIX = "share-space-";
/** Bump when old and new pages can't talk to each other: they then never connect (spec 13 §13.5). */
const PEER_SUFFIX = "-v2";

/** Crypto-random 6-digit PIN, 100000–999999 (no modulo bias). */
export function generatePin(random: (bytes: Uint32Array) => Uint32Array = (b) => crypto.getRandomValues(b)): string {
  const range = 900_000;
  const limit = Math.floor(0x1_0000_0000 / range) * range;
  const buf = new Uint32Array(1);
  for (;;) {
    const n = random(buf)[0];
    if (n < limit) return String(100_000 + (n % range));
  }
}

export function isValidPin(pin: string): boolean {
  return /^[1-9]\d{5}$/.test(pin);
}

export function peerIdForPin(pin: string): string {
  if (!isValidPin(pin)) throw new Error("Invalid PIN");
  return `${PEER_PREFIX}${pin}${PEER_SUFFIX}`;
}

/** "482917" → "482 917" */
export function formatPin(pin: string): string {
  return `${pin.slice(0, 3)} ${pin.slice(3)}`;
}

const transferId = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

const fileOffer = z
  .object({
    t: z.literal("offer"),
    id: transferId,
    kind: z.literal("file"),
    name: z.string().min(1).max(255),
    mime: z.string().max(255).optional(),
    /** No limit here: the session refuses more than 10 MB unless the path is local. */
    size: z.number().int().min(0),
  })
  .strict();

const textOffer = z
  .object({
    t: z.literal("offer"),
    id: transferId,
    kind: z.literal("text"),
    size: z.number().int().min(0).max(DIRECT.maxTextBytes),
    /** Present when the text is inline (size ≤ 64 KB); absent means chunks follow. */
    text: z.string().optional(),
  })
  .strict()
  .refine((m) => m.text === undefined || m.size <= DIRECT.inlineTextBytes, "inline text too large")
  .refine((m) => m.text === undefined || new TextEncoder().encode(m.text).byteLength === m.size, "size mismatch")
  .refine((m) => m.text !== undefined || m.size > DIRECT.inlineTextBytes, "small text must be inline");

export const offerSchema = z.union([fileOffer, textOffer]);

export const controlSchema = z.union([
  z.object({ t: z.literal("approved") }).strict(),
  offerSchema,
  z.object({ t: z.literal("done"), id: transferId, sha256: sha256Hex }).strict(),
  z.object({ t: z.literal("cancel"), id: transferId }).strict(),
  /** Receiver: `bytes` of this transfer are stored so far. */
  z.object({ t: z.literal("ack"), id: transferId, bytes: z.number().int().min(0) }).strict(),
  /** Receiver: everything arrived and the checksum matched. */
  z.object({ t: z.literal("received"), id: transferId }).strict(),
  /** Receiver: can't take (the rest of) this transfer. */
  z.object({ t: z.literal("reject"), id: transferId, reason: z.enum(["size", "space", "storage", "corrupt"]) }).strict(),
  /** Which way the connection runs, as this device sees it (guest) or combined (host). */
  z.object({ t: z.literal("path"), path: z.enum(CONNECTION_PATHS).nullable() }).strict(),
  z.object({ t: z.literal("bye"), reason: z.literal("not-local").optional() }).strict(),
]);

export type RejectReason = Extract<z.infer<typeof controlSchema>, { t: "reject" }>["reason"];

export type Offer = z.infer<typeof offerSchema>;
export type ControlMessage = z.infer<typeof controlSchema>;

/** Largest control string we parse (inline text is ≤ 64 KB; JSON escaping can at most ~6× it). */
const MAX_CONTROL_CHARS = DIRECT.inlineTextBytes * 6 + 1024;

/** Parse an incoming string. Invalid JSON, unknown types and bad fields all return null (ignored). */
export function parseControl(raw: string): ControlMessage | null {
  if (raw.length > MAX_CONTROL_CHARS) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const res = controlSchema.safeParse(data);
  return res.success ? res.data : null;
}

export function newTransferId(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256HexOf(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(await sha256Of(data), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Of(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

/**
 * The checksum in `done`: SHA-256 over the segments' SHA-256 digests, in order. WebCrypto
 * can't hash a stream, and a file can be too big to hold in memory (spec 13 §13.4).
 */
export function checksumOf(segmentDigests: readonly Uint8Array[]): Promise<string> {
  const all = new Uint8Array(segmentDigests.length * 32);
  segmentDigests.forEach((d, i) => all.set(d, i * 32));
  return sha256HexOf(all);
}
