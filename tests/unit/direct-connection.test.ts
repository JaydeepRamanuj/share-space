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

/** Makes getStats() report this remote candidate for the pair in use. */
function setRemote(conn: FakeConn, remote: { candidateType: string; address?: string } | null) {
  const stats: [string, object][] = remote
    ? [
        ["T", { id: "T", type: "transport", selectedCandidatePairId: "P" }],
        ["P", { id: "P", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R" }],
        ["L", { id: "L", type: "local-candidate", candidateType: "host" }],
        ["R", { id: "R", type: "remote-candidate", ...remote }],
      ]
    : [];
  (conn.peerConnection as unknown as { getStats: () => Promise<unknown> }).getStats = async () => new Map(stats);
}
const LOCAL = { candidateType: "host", address: "192.168.1.9" };
const INTERNET = { candidateType: "srflx", address: "203.0.113.7" };
const RELAY = { candidateType: "relay" };

/** Advance fake time in path-check steps, letting each check's async work finish. */
async function pass(ms: number) {
  for (let t = 0; t < ms; t += 500) {
    vi.advanceTimersByTime(500);
    await flush();
  }
}

/** Let real async work (WebCrypto digests) finish; setImmediate stays real under fake timers. */
async function flush(until?: () => boolean) {
  for (let i = 0; i < 50 || (!until && i < 5000); i++) await new Promise((r) => setImmediate(r));
  // A digest can take a while on a busy machine: wait for the condition in real time (performance.now is not faked).
  const giveUp = performance.now() + 2000;
  while (until && !until() && performance.now() < giveUp) await new Promise((r) => setImmediate(r));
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
    expect(peers[0].id).toBe("share-space-111111-v2");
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
    expect(peers[1].id).toBe("share-space-222222-v2");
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
    expect(last()).toEqual({ phase: "connected", transfers: [], path: "internet" });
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

describe("PinHost path and Same Wi-Fi only (spec 13)", () => {
  let peers: FakePeer[];
  let localOnlyArgs: (boolean | undefined)[];
  let states: HostState[];
  let host: PinHost;
  let conn: FakeConn;
  const last = () => states[states.length - 1];
  const sent = (t: string) => conn.sent.map((m) => JSON.parse(m as string)).filter((m) => m.t === t);
  const open = async (localOnly: boolean, remote: Parameters<typeof setRemote>[1]) => {
    host.setLocalOnly(localOnly);
    host.start();
    peers.at(-1)!.emit("open");
    conn = new FakeConn();
    setRemote(conn, remote);
    peers.at(-1)!.emit("connection", conn);
    conn.becomeOpen();
    const approves = localOnly ? remote === LOCAL : true;
    await flush(approves ? () => last().phase === "approve" : undefined);
  };

  beforeEach(() => {
    vi.useFakeTimers(FAKE);
    peers = [];
    localOnlyArgs = [];
    states = [];
    host = new PinHost(
      (id, opts) => {
        const p = new FakePeer(id);
        peers.push(p);
        localOnlyArgs.push(opts?.localOnly);
        return p;
      },
      (s) => states.push(s),
    );
  });
  afterEach(() => {
    host.dispose();
    vi.useRealTimers();
  });

  it("shows the path on approval, then tells the guest; a local path lifts the size limit", async () => {
    await open(false, LOCAL);
    expect(last()).toMatchObject({ phase: "approve", path: "local" });
    expect(conn.sent).toEqual([]);
    host.approve();
    expect(conn.sent.map((m) => JSON.parse(m as string).t)).toEqual(["approved", "path"]);
    expect(sent("path")).toEqual([{ t: "path", path: "local" }]);
    expect(last()).toMatchObject({ phase: "connected", path: "local" });
    expect(host.currentLink?.session.unlimited).toBe(true);
  });

  it("without the switch an internet path is fine but keeps the limit, and follows changes", async () => {
    await open(false, INTERNET);
    host.approve();
    expect(last()).toMatchObject({ phase: "connected", path: "internet" });
    expect(host.currentLink?.session.unlimited).toBe(false);
    setRemote(conn, LOCAL);
    await pass(1000);
    expect(last()).toMatchObject({ phase: "connected", path: "local" });
    expect(host.currentLink?.session.unlimited).toBe(true);
    expect(sent("path").map((m) => m.path)).toEqual(["internet", "local"]);
  });

  it("asks for no ICE servers when on, and makes a new PIN when switched", () => {
    host.setLocalOnly(true);
    expect(peers).toHaveLength(0);
    host.start();
    peers[0].emit("open");
    host.setLocalOnly(true);
    expect(peers).toHaveLength(1);
    host.setLocalOnly(false);
    expect(peers).toHaveLength(2);
    expect(localOnlyArgs).toEqual([true, false]);
  });

  it("on: approves only once the path is known to be local", async () => {
    await open(true, null);
    expect(last().phase).toBe("connecting");
    setRemote(conn, LOCAL);
    await pass(1000);
    await flush(() => last().phase === "approve");
    expect(last()).toMatchObject({ phase: "approve", path: "local" });
  });

  it("on: the guest's view settles it when this browser can't tell", async () => {
    await open(true, { candidateType: "prflx", address: "" });
    expect(last().phase).toBe("connecting");
    conn.emit("data", JSON.stringify({ t: "path", path: "local" }));
    await flush(() => last().phase === "approve");
    expect(last()).toMatchObject({ phase: "approve", path: "local" });
  });

  it.each([
    ["internet", INTERNET],
    ["relay", RELAY],
    ["unknown", null],
  ])("on: refuses a path that stays %s, tells the guest, and never asks for approval", async (_, remote) => {
    await open(true, remote);
    await pass(DIRECT.localPathTimeoutMs + 1000);
    expect(states.some((s) => s.phase === "approve")).toBe(false);
    expect(last()).toEqual({ phase: "error", message: MESSAGES.notLocal, notLocal: true });
    expect(conn.sent).toEqual([JSON.stringify({ t: "bye", reason: "not-local" })]);
    await pass(500);
    expect(conn.closed).toBe(true);
  });

  it("on: ends the session at once when the path leaves the network", async () => {
    await open(true, LOCAL);
    host.approve();
    setRemote(conn, INTERNET);
    await pass(1000);
    expect(last()).toMatchObject({ phase: "ended", by: "self", notLocal: true });
    expect(sent("bye")).toEqual([{ t: "bye", reason: "not-local" }]);
  });

  it("on: cuts the connection without delay when data is still queued", async () => {
    await open(true, LOCAL);
    host.approve();
    (conn as { dataChannel: unknown }).dataChannel = { bufferedAmount: 3_000_000 };
    setRemote(conn, INTERNET);
    vi.advanceTimersByTime(1000);
    await flush(() => last().phase === "ended");
    expect(conn.closed).toBe(true);
    expect(sent("bye")).toEqual([]);
  });

  it("on: tolerates a short unknown path, not a long one", async () => {
    await open(true, LOCAL);
    host.approve();
    setRemote(conn, null);
    await pass(2000);
    expect(last().phase).toBe("connected");
    await pass(DIRECT.localPathTimeoutMs);
    expect(last()).toMatchObject({ phase: "ended", notLocal: true });
  });

  it("on: the connection timeout offers the internet too", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    host.setLocalOnly(true);
    host.start();
    peers[0].emit("open");
    peers[0].emit("connection", new FakeConn());
    vi.advanceTimersByTime(DIRECT.connectTimeoutMs);
    expect(last()).toEqual({ phase: "error", message: MESSAGES.notLocal, notLocal: true });
  });

  it("keeps updating received files after the session ended", async () => {
    await open(false, LOCAL);
    host.approve();
    conn.emit("data", JSON.stringify({ t: "offer", id: "a1", kind: "file", name: "a", size: 0 }));
    const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    conn.emit("data", JSON.stringify({ t: "done", id: "a1", sha256: empty }));
    conn.emit("data", JSON.stringify({ t: "bye" }));
    expect(last().phase).toBe("ended");
    await flush(() => (last() as Extract<HostState, { phase: "ended" }>).transfers[0].status === "done");
    expect(last()).toMatchObject({ phase: "ended", transfers: [{ id: "a1", status: "done" }] });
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

  it("reports its own path before approval and uses the host's answer after", async () => {
    guest.connect("482917");
    peers[0].emit("open");
    const conn = peers[0].outgoing[0];
    setRemote(conn, INTERNET);
    conn.becomeOpen();
    await flush(() => last().phase === "waiting");
    expect(conn.sent.map((m) => JSON.parse(m as string).t)).toEqual(["hello", "path"]);
    expect(conn.sent[1]).toBe(JSON.stringify({ t: "path", path: "internet" }));
    conn.emit("data", JSON.stringify({ t: "approved" }));
    expect(guest.currentLink?.session.unlimited).toBe(false);
    conn.emit("data", JSON.stringify({ t: "path", path: "local" }));
    expect(last()).toMatchObject({ phase: "connected", path: "local" });
    expect(guest.currentLink?.session.unlimited).toBe(true);
  });

  it("says why when the phone refuses because of the network", async () => {
    guest.connect("482917");
    peers[0].emit("open");
    const conn = peers[0].outgoing[0];
    conn.becomeOpen();
    await flush(() => last().phase === "waiting");
    conn.emit("data", JSON.stringify({ t: "bye", reason: "not-local" }));
    conn.emit("close");
    expect(last()).toEqual({ phase: "enter", error: MESSAGES.notLocalGuest });
  });
});
