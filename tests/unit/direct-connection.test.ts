import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MESSAGES,
  PinGuest,
  PinHost,
  type ConnLike,
  type GuestState,
  type HostState,
  type PeerLike,
} from "@/lib/direct/connection";
import { DIRECT } from "@/lib/direct/protocol";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the fake emitter accepts every listener shape
type Handler = (...args: any[]) => void;

class Emitter {
  private handlers = new Map<string, Handler[]>();
  on(event: string, cb: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
    return this;
  }
  emit(event: string, ...args: unknown[]) {
    for (const h of this.handlers.get(event) ?? []) h(...args);
  }
}

const SDP_A = "v=0\r\na=fingerprint:sha-256 AA:AA\r\n";
const SDP_B = "v=0\r\na=fingerprint:sha-256 BB:BB\r\n";

class FakeConn extends Emitter implements ConnLike {
  open = false;
  closed = false;
  sent: unknown[] = [];
  dataChannel = null;
  peerConnection = {
    localDescription: { sdp: SDP_A },
    remoteDescription: { sdp: SDP_B },
    getStats: async () => new Map(),
  } as unknown as RTCPeerConnection;
  send(d: unknown) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
  }
  becomeOpen() {
    this.open = true;
    this.emit("open");
  }
}

class FakePeer extends Emitter implements PeerLike {
  destroyed = false;
  disconnected = false;
  outgoing: FakeConn[] = [];
  constructor(readonly id: string | undefined) {
    super();
  }
  connect(): ConnLike {
    const c = new FakeConn();
    this.outgoing.push(c);
    return c;
  }
  disconnect() {
    this.disconnected = true;
  }
  destroy() {
    this.destroyed = true;
  }
}

/** Let real async work (WebCrypto digests) finish; setImmediate stays real under fake timers. */
async function flush(until: () => boolean = () => false) {
  for (let i = 0; i < 50 || (!until() && i < 5000); i++) await new Promise((r) => setImmediate(r));
}

const FAKE = { toFake: ["setTimeout", "clearTimeout", "Date"] as ("setTimeout" | "clearTimeout" | "Date")[] };

describe("PinHost", () => {
  let peers: FakePeer[];
  let states: HostState[];
  let pins: string[];
  let host: PinHost;

  beforeEach(() => {
    vi.useFakeTimers(FAKE);
    peers = [];
    states = [];
    pins = ["111111", "222222", "333333", "444444", "555555", "666666", "777777"];
    host = new PinHost(
      (id) => {
        const p = new FakePeer(id);
        peers.push(p);
        return p;
      },
      (s) => states.push(s),
      { now: () => Date.now() },
      () => pins.shift() as string,
    );
  });
  afterEach(() => {
    host.dispose();
    vi.useRealTimers();
  });

  const last = () => states[states.length - 1];

  it("shows a PIN once the peer id is registered", () => {
    host.start();
    expect(peers[0].id).toBe("share-space-111111-v1");
    expect(last().phase).toBe("starting");
    peers[0].emit("open", peers[0].id);
    expect(last()).toMatchObject({ phase: "pin", pin: "111111", expiresAt: Date.now() + DIRECT.pinTtlMs });
  });

  it("rotates the PIN after 2 minutes and destroys the old peer", () => {
    host.start();
    peers[0].emit("open");
    vi.advanceTimersByTime(DIRECT.pinTtlMs - 1);
    expect(peers).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(peers[0].destroyed).toBe(true);
    expect(peers[1].id).toBe("share-space-222222-v1");
    peers[1].emit("open");
    expect(last()).toMatchObject({ phase: "pin", pin: "222222" });
  });

  it("retries another PIN on a collision, at most 5 times", () => {
    host.start();
    for (let i = 0; i < 4; i++) peers[i].emit("error", { type: "unavailable-id" });
    expect(peers).toHaveLength(5);
    peers[4].emit("open");
    expect(last()).toMatchObject({ phase: "pin", pin: "555555" });

    pins.push("888888", "999999", "123456");
    host.start();
    for (let i = 5; i < 10; i++) peers[i].emit("error", { type: "unavailable-id" });
    expect(peers).toHaveLength(10);
    expect(last()).toEqual({ phase: "error", message: MESSAGES.noPin });
  });

  it("accepts one device per PIN, releases the PIN once connected, and asks for approval", async () => {
    host.start();
    peers[0].emit("open");
    const first = new FakeConn();
    peers[0].emit("connection", first);
    expect(last().phase).toBe("connecting");

    const second = new FakeConn();
    peers[0].emit("connection", second);
    expect(second.closed).toBe(true);
    expect(first.closed).toBe(false);

    first.becomeOpen();
    expect(peers[0].disconnected).toBe(true);
    expect(peers[0].destroyed).toBe(false);
    await flush(() => last().phase === "approve");
    const s = last();
    expect(s.phase).toBe("approve");
    expect(s.phase === "approve" && s.code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);

    // A third device after the PIN was released is refused too.
    const third = new FakeConn();
    peers[0].emit("connection", third);
    expect(third.closed).toBe(true);

    // The PIN no longer rotates while a device is connected.
    vi.advanceTimersByTime(DIRECT.pinTtlMs * 2);
    expect(peers).toHaveLength(1);
  });

  it("sends nothing and ignores data before approval; approve sends { t: approved }", async () => {
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    peers[0].emit("connection", conn);
    conn.becomeOpen();
    await flush(() => ["approve", "waiting"].includes(last().phase));
    conn.emit("data", JSON.stringify({ t: "offer", id: "a1", kind: "text", size: 2, text: "hi" }));
    expect(conn.sent).toEqual([]);
    host.approve();
    expect(conn.sent).toEqual([JSON.stringify({ t: "approved" })]);
    expect(last()).toEqual({ phase: "connected", transfers: [] });
    conn.emit("data", JSON.stringify({ t: "offer", id: "a2", kind: "text", size: 2, text: "yo" }));
    await flush();
    const s = last();
    expect(s.phase === "connected" && s.transfers.map((t) => t.text)).toEqual(["yo"]);
  });

  it("shows the guest's hello and the peer address on the approval screen; ignores a second or bad hello", async () => {
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    (conn.peerConnection as unknown as { getStats: () => Promise<Map<string, object>> }).getStats = async () =>
      new Map<string, object>([
        ["T", { id: "T", type: "transport", selectedCandidatePairId: "P" }],
        ["P", { id: "P", type: "candidate-pair", remoteCandidateId: "R" }],
        ["R", { id: "R", type: "remote-candidate", address: "203.0.113.7", candidateType: "srflx" }],
      ]);
    peers[0].emit("connection", conn);
    conn.becomeOpen();
    // A malformed hello is ignored.
    conn.emit("data", JSON.stringify({ t: "hello", device: { os: "<script>", browser: "x", deviceType: "desktop" } }));
    conn.emit("data", JSON.stringify({ t: "hello", device: { os: "Windows", browser: "Chrome", deviceType: "desktop" } }));
    conn.emit("data", JSON.stringify({ t: "hello", device: { os: "macOS", browser: "Safari", deviceType: "desktop" } }));
    await flush(() => last().phase === "approve" && !!(last() as { peer: { network: unknown } }).peer.network);
    expect(last()).toMatchObject({
      phase: "approve",
      peer: {
        device: { os: "Windows", browser: "Chrome", deviceType: "desktop" },
        network: { kind: "public", address: "203.0.113.7" },
      },
    });
    expect(conn.sent).toEqual([]);
    // After approval a hello goes to the session, which ignores unknown messages.
    host.approve();
    expect(last()).toEqual({ phase: "connected", transfers: [] });
  });

  it("forgets the previous guest's details after decline", async () => {
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    peers[0].emit("connection", conn);
    conn.becomeOpen();
    conn.emit("data", JSON.stringify({ t: "hello", device: { os: "Windows", browser: "Chrome", deviceType: "desktop" } }));
    await flush(() => last().phase === "approve");
    host.decline();
    peers[1].emit("open");
    const next = new FakeConn();
    peers[1].emit("connection", next);
    next.becomeOpen();
    await flush(() => last().phase === "approve");
    expect(last()).toMatchObject({ phase: "approve", peer: { device: null, network: null } });
  });

  it("decline closes the connection and shows a fresh PIN", async () => {
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    peers[0].emit("connection", conn);
    conn.becomeOpen();
    await flush(() => ["approve", "waiting"].includes(last().phase));
    host.decline();
    expect(conn.closed).toBe(true);
    expect(peers[0].destroyed).toBe(true);
    peers[1].emit("open");
    expect(last()).toMatchObject({ phase: "pin", pin: "222222" });
  });

  it("shows the connection-timeout message when the channel doesn't open in 15 s", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    peers[0].emit("connection", conn);
    vi.advanceTimersByTime(DIRECT.connectTimeoutMs);
    expect(last()).toEqual({ phase: "error", message: MESSAGES.connectTimeout });
    expect(conn.closed).toBe(true);
    await flush();
    expect(info).toHaveBeenCalled();
    info.mockRestore();
  });

  it("ends the session when the other device says bye", async () => {
    host.start();
    peers[0].emit("open");
    const conn = new FakeConn();
    peers[0].emit("connection", conn);
    conn.becomeOpen();
    await flush(() => ["approve", "waiting"].includes(last().phase));
    host.approve();
    conn.emit("data", JSON.stringify({ t: "bye" }));
    await flush();
    expect(last()).toMatchObject({ phase: "ended", by: "peer" });
    expect(conn.closed).toBe(true);
  });
});

describe("PinGuest", () => {
  let peers: FakePeer[];
  let states: GuestState[];
  let guest: PinGuest;

  beforeEach(() => {
    vi.useFakeTimers(FAKE);
    peers = [];
    states = [];
    guest = new PinGuest(
      (id) => {
        const p = new FakePeer(id);
        peers.push(p);
        return p;
      },
      (s) => states.push(s),
      () => ({ os: "Windows", browser: "Chrome", deviceType: "desktop" }),
    );
  });
  afterEach(() => {
    guest.dispose();
    vi.useRealTimers();
  });

  const last = () => states[states.length - 1];

  it("connects to the PIN's peer id, shows the code, and waits for approval", async () => {
    guest.connect("482917");
    expect(peers[0].id).toBeUndefined();
    peers[0].emit("open");
    const conn = peers[0].outgoing[0];
    conn.becomeOpen();
    await flush(() => ["approve", "waiting"].includes(last().phase));
    expect(last().phase).toBe("waiting");
    // The only thing sent before approval is the hello with the device type.
    expect(conn.sent).toEqual([
      JSON.stringify({ t: "hello", device: { os: "Windows", browser: "Chrome", deviceType: "desktop" } }),
    ]);
    // Anything but "approved" is ignored before approval.
    conn.emit("data", JSON.stringify({ t: "offer", id: "a1", kind: "text", size: 2, text: "hi" }));
    expect(last().phase).toBe("waiting");
    conn.emit("data", JSON.stringify({ t: "approved" }));
    expect(last()).toEqual({ phase: "connected", transfers: [] });
  });

  it("says no phone shows the PIN on peer-unavailable", () => {
    guest.connect("482917");
    peers[0].emit("open");
    peers[0].emit("error", { type: "peer-unavailable" });
    expect(last()).toEqual({ phase: "enter", error: MESSAGES.peerUnavailable });
    expect(peers[0].destroyed).toBe(true);
  });

  it("says declined when the host closes before approving", async () => {
    guest.connect("482917");
    peers[0].emit("open");
    const conn = peers[0].outgoing[0];
    conn.becomeOpen();
    await flush(() => ["approve", "waiting"].includes(last().phase));
    conn.emit("close");
    expect(last()).toEqual({ phase: "enter", error: MESSAGES.declined });
  });

  it("times out after 15 s when the channel never opens", () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    guest.connect("482917");
    peers[0].emit("open");
    vi.advanceTimersByTime(DIRECT.connectTimeoutMs);
    expect(last()).toEqual({ phase: "enter", error: MESSAGES.connectTimeout });
  });
});
