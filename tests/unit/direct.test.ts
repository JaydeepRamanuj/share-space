import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as iceGET } from "@/app/api/ice/route";
import { buildCsp } from "@/lib/csp";
import { chunkCount, chunks, Reassembler } from "@/lib/direct/chunker";
import { peerServerConfig, peerServerCspSources } from "@/lib/direct/peer-server";
import {
  DIRECT,
  formatPin,
  generatePin,
  isValidPin,
  parseControl,
  peerIdForPin,
  sha256HexOf,
} from "@/lib/direct/protocol";
import { SAS_ALPHABET, sdpFingerprints, securityCode } from "@/lib/direct/sas";
import { TransferSession, type DirectChannel, type Transfer } from "@/lib/direct/transfer-session";
import { ConfigError, resetEnvCache } from "@/lib/env";
import { cloudflareTurnServers, iceConfig, iceServersFromEnv, DEFAULT_STUN, TURN_TTL_SECONDS } from "@/lib/server/ice";
import { parseEnv } from "@/lib/env";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";

const FP_A = "sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
const FP_B = "sha-256 11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF:11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF";

function bytes(n: number, seed = 1): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(n));
  for (let i = 0; i < n; i++) out[i] = (i * 31 + seed) & 0xff;
  return out;
}

describe("chunker", () => {
  it("splits and reassembles, including empty and exact-multiple sizes", () => {
    const size = DIRECT.chunkBytes;
    for (const n of [0, 1, size - 1, size, size + 1, size * 3, size * 3 + 7]) {
      const data = bytes(n);
      const parts = [...chunks(data)];
      expect(parts.length).toBe(chunkCount(n));
      expect(parts.every((p) => p.byteLength <= size && p.byteLength > 0)).toBe(true);
      const r = new Reassembler(n);
      for (const p of parts) r.push(p);
      expect(r.complete).toBe(true);
      expect(r.buffer).toEqual(data);
    }
  });

  it("refuses more bytes than declared and reports short data", () => {
    const r = new Reassembler(10);
    r.push(new Uint8Array(6));
    expect(r.complete).toBe(false);
    expect(() => r.push(new Uint8Array(5))).toThrow(RangeError);
  });
});

describe("security code", () => {
  it("is the same whichever side computes it", async () => {
    const a = await securityCode(FP_A, FP_B);
    const b = await securityCode(FP_B, FP_A);
    expect(a).toBe(b);
    expect(a).toMatch(new RegExp(`^[${SAS_ALPHABET}]{4}-[${SAS_ALPHABET}]{4}$`));
  });

  it("changes when either fingerprint changes", async () => {
    const base = await securityCode(FP_A, FP_B);
    expect(await securityCode(FP_A, FP_B.replace("11:22", "11:23"))).not.toBe(base);
    expect(await securityCode(FP_A.replace("AA:BB", "AA:BC"), FP_B)).not.toBe(base);
  });

  it("reads and normalises SDP fingerprint lines", () => {
    const sdp = [
      "v=0",
      "a=fingerprint:SHA-256 aa:bb:cc",
      "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
      "a=fingerprint:sha-256 AA:BB:CC",
      "a=setup:actpass",
    ].join("\r\n");
    expect(sdpFingerprints(sdp)).toEqual(["sha-256 AA:BB:CC"]);
    expect(sdpFingerprints("v=0\r\n")).toEqual([]);
  });
});

describe("PIN", () => {
  it("is 6 digits in 100000–999999 and rejection-samples biased values", () => {
    for (let i = 0; i < 200; i++) expect(isValidPin(generatePin())).toBe(true);
    const values = [0xffffffff, 0]; // the first is in the biased tail and must be skipped
    const pin = generatePin((b) => {
      b[0] = values.shift() as number;
      return b;
    });
    expect(pin).toBe("100000");
  });

  it("builds the peer id and formats for display", () => {
    expect(peerIdForPin("482917")).toBe("share-space-482917-v1");
    expect(() => peerIdForPin("012345")).toThrow();
    expect(formatPin("482917")).toBe("482 917");
  });
});

describe("control message validation", () => {
  const id = "abc123";
  it("accepts the spec's messages", () => {
    expect(parseControl(JSON.stringify({ t: "approved" }))).toEqual({ t: "approved" });
    expect(parseControl(JSON.stringify({ t: "offer", id, kind: "file", name: "a.pdf", mime: "application/pdf", size: 10 })))
      .toMatchObject({ kind: "file" });
    expect(parseControl(JSON.stringify({ t: "offer", id, kind: "text", size: 2, text: "hi" }))).toMatchObject({ text: "hi" });
    expect(parseControl(JSON.stringify({ t: "done", id, sha256: "a".repeat(64) }))).toMatchObject({ t: "done" });
    expect(parseControl(JSON.stringify({ t: "cancel", id }))).toEqual({ t: "cancel", id });
    expect(parseControl(JSON.stringify({ t: "bye" }))).toEqual({ t: "bye" });
  });

  it("ignores unknown, malformed and oversized messages", () => {
    for (const raw of [
      "not json",
      JSON.stringify({ t: "hello" }),
      JSON.stringify({ t: "approved", extra: 1 }),
      JSON.stringify({ t: "offer", id, kind: "file", name: "a", size: DIRECT.maxFileBytes + 1 }),
      JSON.stringify({ t: "offer", id, kind: "file", name: "", size: 1 }),
      JSON.stringify({ t: "offer", id: "bad id!", kind: "file", name: "a", size: 1 }),
      JSON.stringify({ t: "offer", id, kind: "text", size: 3, text: "hi" }), // size mismatch
      JSON.stringify({ t: "offer", id, kind: "text", size: 10 }), // small text must be inline
      JSON.stringify({ t: "offer", id, kind: "text", size: DIRECT.maxTextBytes + 1 }),
      JSON.stringify({ t: "done", id, sha256: "xyz" }),
    ]) {
      expect(parseControl(raw)).toBeNull();
    }
  });
});

// ---- TransferSession over an in-memory channel pair ----

type Wire = { send: (d: string | Uint8Array<ArrayBuffer>) => void };

function pair(opts: { tamper?: (d: string | Uint8Array<ArrayBuffer>) => string | Uint8Array<ArrayBuffer> | null } = {}) {
  const lists: { a: Transfer[]; b: Transfer[] } = { a: [], b: [] };
  const peers: { a?: TransferSession; b?: TransferSession } = {};
  const mk = (to: () => TransferSession): DirectChannel & Wire => ({
    send: (d) => {
      // Copy like a real data channel would, then deliver asynchronously in order.
      const copy = typeof d === "string" ? d : new Uint8Array(d).slice();
      const out = opts.tamper ? opts.tamper(copy) : copy;
      if (out !== null) queueMicrotask(() => to().receive(typeof out === "string" ? out : out.buffer));
    },
    bufferedAmount: () => 0,
    waitForDrain: () => Promise.resolve(),
  });
  const a = new TransferSession(mk(() => peers.b as TransferSession), { onChange: (t) => (lists.a = [...t]) });
  const b = new TransferSession(mk(() => peers.a as TransferSession), { onChange: (t) => (lists.b = [...t]) });
  Object.assign(peers, { a, b });
  return { a, b, lists };
}

async function settle(check: () => boolean) {
  for (let i = 0; i < 2000 && !check(); i++) await new Promise((r) => setTimeout(r, 1));
  expect(check()).toBe(true);
}

describe("TransferSession", () => {
  it("sends a file and the receiver gets identical, verified bytes", async () => {
    const data = bytes(DIRECT.chunkBytes * 5 + 123, 7);
    const { a, lists } = pair();
    expect(a.sendFile(new File([data], "photo.png", { type: "image/png" }))).toBeNull();
    await settle(() => lists.b[0]?.status === "done");
    const got = lists.b[0];
    expect(got).toMatchObject({ direction: "in", kind: "file", name: "photo.png", size: data.byteLength });
    const received = new Uint8Array(await (got.blob as Blob).arrayBuffer());
    expect(await sha256HexOf(received)).toBe(await sha256HexOf(data));
    expect(lists.a[0]).toMatchObject({ direction: "out", status: "done", bytes: data.byteLength });
  });

  it("sends an empty file, inline text and chunked text", async () => {
    const { a, lists } = pair();
    a.sendFile(new File([], "empty.txt"));
    a.sendText("meet at gate 4 at 6:15");
    const long = "x".repeat(DIRECT.inlineTextBytes + 5000);
    a.sendText(long);
    await settle(() => lists.b.length === 3 && lists.b.every((t) => t.status === "done"));
    const byKind = [...lists.b].reverse();
    expect(byKind[0]).toMatchObject({ kind: "file", size: 0 });
    expect(byKind[1].text).toBe("meet at gate 4 at 6:15");
    expect(byKind[2].text).toBe(long);
  });

  it("keeps received files as inert bytes unless they are plain media", async () => {
    const { a, lists } = pair();
    a.sendFile(new File(["<script>alert(1)</script>"], "x.html", { type: "text/html" }));
    await settle(() => lists.b[0]?.status === "done");
    expect(lists.b[0].blob?.type).toBe("application/octet-stream");
  });

  it("fails the transfer when a chunk is corrupted (SHA-256 mismatch)", async () => {
    let flipped = false;
    const { a, lists } = pair({
      tamper: (d) => {
        if (typeof d !== "string" && !flipped) {
          flipped = true;
          d[0] ^= 0xff;
        }
        return d;
      },
    });
    a.sendFile(new File([bytes(40_000)], "a.bin"));
    await settle(() => lists.b[0]?.status === "failed");
    expect(lists.b[0].error).toMatch(/corrupted/);
    expect(lists.b[0].blob).toBeUndefined();
  });

  it("fails when bytes go missing or exceed the declared size", async () => {
    let dropped = false;
    const short = pair({
      tamper: (d) => {
        if (typeof d !== "string" && !dropped) {
          dropped = true;
          return null;
        }
        return d;
      },
    });
    short.a.sendFile(new File([bytes(40_000)], "a.bin"));
    await settle(() => short.lists.b[0]?.status === "failed");
    expect(short.lists.b[0].error).toMatch(/missing/);

    const { b, lists } = pair();
    b.receive(JSON.stringify({ t: "offer", id: "x1", kind: "file", name: "a.bin", size: 4 }));
    b.receive(new Uint8Array(5).buffer);
    expect(lists.b[0]).toMatchObject({ status: "failed", error: "Size didn't match" });
  });

  it("refuses files over 10 MB before sending", () => {
    const { a, lists } = pair();
    const big = new File([new Uint8Array(DIRECT.maxFileBytes + 1)], "big.bin");
    expect(a.sendFile(big)).toMatch(/10 MB/);
    expect(lists.a).toHaveLength(0);
  });

  it("queues one transfer at a time and can cancel a queued one", async () => {
    const { a, lists } = pair();
    a.sendFile(new File([bytes(50_000)], "one.bin"));
    a.sendFile(new File([bytes(10)], "two.bin"));
    const two = lists.a.find((t) => t.name === "two.bin") as Transfer;
    expect(two.status).toBe("queued");
    a.cancel(two.id);
    await settle(() => lists.b.some((t) => t.name === "one.bin" && t.status === "done"));
    expect(lists.a.find((t) => t.name === "two.bin")?.status).toBe("cancelled");
    expect(lists.b.some((t) => t.name === "two.bin")).toBe(false);
  });

  it("pauses on a full buffer until it drains", async () => {
    let buffered = DIRECT.bufferedHighWater + 1;
    const sent: unknown[] = [];
    const waitForDrain = vi.fn(async () => {
      buffered = 0;
    });
    const s = new TransferSession(
      { send: (d) => sent.push(d), bufferedAmount: () => buffered, waitForDrain },
      { onChange: () => undefined },
    );
    s.sendFile(new File([bytes(DIRECT.chunkBytes * 2)], "a.bin"));
    await settle(() => sent.length === 4); // offer, 2 chunks, done
    expect(waitForDrain).toHaveBeenCalledTimes(1);
  });

  it("marks unfinished transfers failed when the connection closes", async () => {
    const s = new TransferSession(
      { send: () => undefined, bufferedAmount: () => 0, waitForDrain: () => Promise.resolve() },
      { onChange: () => undefined },
    );
    s.receive(JSON.stringify({ t: "offer", id: "x1", kind: "file", name: "a.bin", size: 100 }));
    s.close();
    expect(s.list[0]).toMatchObject({ status: "failed" });
  });
});

describe("ICE config and CSP", () => {
  beforeEach(() => {
    resetEnvCache();
    setRoomStoreForTests(new MemoryRoomStore());
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
    setRoomStoreForTests(undefined);
  });

  it("defaults to Google STUN and appends servers from ICE_SERVERS_JSON", () => {
    expect(iceServersFromEnv(undefined)).toEqual([DEFAULT_STUN]);
    const turn = { urls: ["turn:turn.example.com:3478"], username: "u", credential: "c" };
    expect(iceServersFromEnv(JSON.stringify([turn]))).toEqual([DEFAULT_STUN, turn]);
  });

  it("rejects invalid ICE_SERVERS_JSON without echoing it", () => {
    for (const raw of ["{", JSON.stringify({ urls: "turn:x" }), JSON.stringify([{ urls: "http://x" }]), JSON.stringify([{ urls: "turn:x", extra: 1 }])]) {
      expect(() => iceServersFromEnv(raw)).toThrow(ConfigError);
    }
    try {
      iceServersFromEnv('[{"urls":"turn:x","credential":"SECRET"},1]');
    } catch (e) {
      expect(String(e)).not.toContain("SECRET");
    }
  });

  it("GET /api/ice returns ICE servers and the signalling server, no-store, rate limited", async () => {
    vi.stubEnv("ICE_SERVERS_JSON", JSON.stringify([{ urls: "turn:turn.example.com", username: "u", credential: "c" }]));
    vi.stubEnv("PEER_SERVER_URL", "http://localhost:9000/peerjs");
    const call = () => iceGET(new Request("http://localhost/api/ice", { headers: { "x-forwarded-for": "198.51.100.4" } }));
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      iceServers: [DEFAULT_STUN, { urls: "turn:turn.example.com", username: "u", credential: "c" }],
      peer: { host: "localhost", port: 9000, path: "/peerjs", secure: false },
    });
    let last = res;
    for (let i = 0; i < 30; i++) last = await call();
    expect(last.status).toBe(429);
  });

  describe("Cloudflare TURN (D-058)", () => {
    const env = parseEnv({ CLOUDFLARE_TURN_KEY_ID: "key_1", CLOUDFLARE_TURN_API_TOKEN: "TOKEN" });
    const answer = {
      iceServers: [
        { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"] },
        {
          urls: [
            "turn:turn.cloudflare.com:3478?transport=udp",
            "turn:turn.cloudflare.com:53?transport=udp",
            "turns:turn.cloudflare.com:443?transport=tcp",
          ],
          username: "short-user",
          credential: "short-cred",
        },
      ],
    };

    it("mints short-lived credentials, drops port 53, keeps the token server-side", async () => {
      const fetchImpl = vi.fn(async () => Response.json(answer));
      const servers = await cloudflareTurnServers(env, fetchImpl as unknown as typeof fetch);
      expect(servers).toEqual([
        { urls: ["stun:stun.cloudflare.com:3478"] },
        {
          urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"],
          username: "short-user",
          credential: "short-cred",
        },
      ]);
      const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://rtc.live.cloudflare.com/v1/turn/keys/key_1/credentials/generate-ice-servers");
      expect(init.method).toBe("POST");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer TOKEN");
      expect(JSON.parse(String(init.body))).toEqual({ ttl: TURN_TTL_SECONDS });
      expect(JSON.stringify(servers)).not.toContain("TOKEN");
    });

    it("accepts the older single-object answer", async () => {
      const one = { iceServers: { urls: "turn:turn.cloudflare.com:3478", username: "u", credential: "c" } };
      const servers = await cloudflareTurnServers(env, (async () => Response.json(one)) as unknown as typeof fetch);
      expect(servers).toEqual([{ urls: ["turn:turn.cloudflare.com:3478"], username: "u", credential: "c" }]);
    });

    it("falls back to STUN only when Cloudflare fails, without logging secrets", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const failing = [
        async () => new Response("no", { status: 401 }),
        async () => Response.json({ nope: true }),
        async () => {
          throw new Error("network");
        },
      ];
      for (const f of failing) {
        const cfg = await iceConfig(env, f as unknown as typeof fetch);
        expect(cfg.iceServers).toEqual([DEFAULT_STUN]);
      }
      expect(JSON.stringify(warn.mock.calls)).not.toContain("TOKEN");
      warn.mockRestore();
    });

    it("is off without the key, and the env needs both variables", async () => {
      const fetchImpl = vi.fn();
      expect(await cloudflareTurnServers(parseEnv({}), fetchImpl as unknown as typeof fetch)).toEqual([]);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(() => parseEnv({ CLOUDFLARE_TURN_KEY_ID: "key_1" })).toThrow(ConfigError);
      expect(() => parseEnv({ CLOUDFLARE_TURN_API_TOKEN: "TOKEN" })).toThrow(ConfigError);
    });
  });

  it("puts the signalling server's origins in connect-src", () => {
    const def = peerServerConfig(undefined);
    expect(def).toEqual({ host: "0.peerjs.com", port: 443, path: "/", secure: true });
    expect(peerServerCspSources(def)).toEqual(["https://0.peerjs.com", "wss://0.peerjs.com"]);
    expect(peerServerCspSources(peerServerConfig("http://localhost:9000/peerjs"))).toEqual([
      "http://localhost:9000",
      "ws://localhost:9000",
    ]);
    const csp = buildCsp("n", { peerSources: peerServerCspSources(def) });
    expect(csp).toMatch(/connect-src [^;]*https:\/\/0\.peerjs\.com wss:\/\/0\.peerjs\.com/);
  });
});
