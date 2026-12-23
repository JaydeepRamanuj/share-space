import { DIRECT, generatePin, parseControl, peerIdForPin } from "./protocol";
import { currentDevice, parseHello, peerNetworkOf, type DeviceInfo, type PeerNetwork } from "./device-info";
import { securityCodeFor } from "./sas";
import { TransferSession, type DirectChannel, type Transfer } from "./transfer-session";

/**
 * Host (PIN) and guest (enter PIN) connection flows (docs/specs/07-direct-transfer.md).
 * PeerJS is injected through a small structural interface so the flows can be unit-tested
 * with fake peers and fake timers. Before the host approves, the only messages are the guest's
 * `hello` (its device type, spec 12 §Phase 14) and the host's `approved`.
 */

// ---- the parts of PeerJS we use ----

export interface ConnLike {
  readonly open: boolean;
  readonly peerConnection: RTCPeerConnection | null | undefined;
  readonly dataChannel: RTCDataChannel | null | undefined;
  on(event: "open" | "close", cb: () => void): unknown;
  on(event: "data", cb: (data: unknown) => void): unknown;
  on(event: "error", cb: (err: unknown) => void): unknown;
  send(data: string | Uint8Array<ArrayBuffer>): unknown;
  close(): void;
}

export interface PeerLike {
  on(event: "open", cb: (id: string) => void): unknown;
  on(event: "connection", cb: (conn: ConnLike) => void): unknown;
  on(event: "error", cb: (err: { type?: string }) => void): unknown;
  connect(peerId: string, options: { reliable: boolean; serialization: "raw" }): ConnLike;
  disconnect(): void;
  destroy(): void;
}

/** Creates a PeerJS peer. `id` undefined = let the server assign one (guest). */
export type PeerFactory = (id: string | undefined) => PeerLike;

export type Clock = { now(): number };
const realClock: Clock = { now: () => Date.now() };

// ---- messages shown to the user ----

export const MESSAGES = {
  connectTimeout: "Couldn't connect directly. Your network may block peer-to-peer connections.",
  server: "Couldn't reach the connection server. Check your internet connection and try again.",
  noPin: "Couldn't get a free PIN. Try again in a moment.",
  peerUnavailable: "No phone is showing this PIN. Check the number, or show a new PIN on your phone.",
  declined: "The connection was declined or the PIN expired. Show a new PIN on your phone and try again.",
  peerLeft: "The other device left before you approved.",
  noCode: "Couldn't create a security code for this connection. Try again.",
} as const;

// ---- shared: the approved session over a PeerJS connection ----

export type LinkEvents = {
  onTransfers: (transfers: readonly Transfer[]) => void;
  /** The session ended: `"self"` after End session, `"peer"` when the other side left. */
  onEnded: (by: "self" | "peer") => void;
};

function channelFor(conn: ConnLike): DirectChannel {
  const dc = conn.dataChannel;
  if (dc) dc.bufferedAmountLowThreshold = DIRECT.bufferedLowThreshold;
  return {
    send: (data) => void conn.send(data),
    bufferedAmount: () => conn.dataChannel?.bufferedAmount ?? 0,
    waitForDrain: () =>
      new Promise<void>((resolve) => {
        const ch = conn.dataChannel;
        if (!ch || ch.readyState !== "open" || ch.bufferedAmount <= DIRECT.bufferedLowThreshold) return resolve();
        const done = () => {
          ch.removeEventListener("bufferedamountlow", done);
          ch.removeEventListener("close", done);
          resolve();
        };
        ch.addEventListener("bufferedamountlow", done);
        ch.addEventListener("close", done);
      }),
  };
}

/** Wraps an open, approved connection. Routes data to the session and handles bye/close. */
export class Link {
  readonly session: TransferSession;
  private ended = false;

  constructor(
    private readonly conn: ConnLike,
    private readonly events: LinkEvents,
  ) {
    this.session = new TransferSession(channelFor(conn), {
      onChange: events.onTransfers,
      onBye: () => this.finish("peer"),
    });
  }

  receive(data: unknown) {
    this.session.receive(data);
  }

  /** The connection closed underneath us. */
  closed() {
    this.finish("peer");
  }

  /** End session: tell the other side, then close. */
  end() {
    if (this.ended) return;
    try {
      this.conn.send(JSON.stringify({ t: "bye" }));
    } catch {
      // already closed
    }
    // Give the bye a moment to leave before the channel closes.
    setTimeout(() => this.conn.close(), 200);
    this.finish("self");
  }

  private finish(by: "self" | "peer") {
    if (this.ended) return;
    this.ended = true;
    this.session.close();
    if (by === "peer") this.conn.close();
    this.events.onEnded(by);
  }
}

/** Console-only diagnostics when a connection times out: which ICE candidate types were seen. */
export async function logCandidateTypes(pc: RTCPeerConnection | null | undefined): Promise<void> {
  if (!pc) return;
  try {
    const stats = await pc.getStats();
    const local = new Set<string>();
    const remote = new Set<string>();
    stats.forEach((s: { type: string; candidateType?: string }) => {
      if (s.type === "local-candidate" && s.candidateType) local.add(s.candidateType);
      if (s.type === "remote-candidate" && s.candidateType) remote.add(s.candidateType);
    });
    // Types only (host/srflx/relay), never addresses.
    console.info("Direct transfer: no connection. ICE candidate types seen:", {
      local: [...local],
      remote: [...remote],
    });
  } catch {
    // ignore
  }
}

// ---- host ----

/** What the host knows about the device asking to connect. Both parts can be faked. */
export type PeerDetails = { device: DeviceInfo | null; network: PeerNetwork | null };

export type HostState =
  | { phase: "starting" }
  | { phase: "pin"; pin: string; expiresAt: number; notice?: string }
  | { phase: "connecting" }
  | { phase: "approve"; code: string; peer: PeerDetails }
  | { phase: "connected"; transfers: readonly Transfer[] }
  | { phase: "ended"; by: "self" | "peer"; transfers: readonly Transfer[] }
  | { phase: "error"; message: string };

export class PinHost {
  private peer: PeerLike | null = null;
  private conn: ConnLike | null = null;
  private link: Link | null = null;
  private attempts = 0;
  private rotateTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;
  private transfers: readonly Transfer[] = [];
  private peerDetails: PeerDetails = { device: null, network: null };
  state: HostState = { phase: "starting" };

  constructor(
    private readonly createPeer: PeerFactory,
    private readonly onState: (s: HostState) => void,
    private readonly clock: Clock = realClock,
    private readonly pinSource: () => string = generatePin,
  ) {}

  start(notice?: string) {
    this.attempts = 0;
    this.newPin(notice);
  }

  get currentLink(): Link | null {
    return this.link;
  }

  approve() {
    const conn = this.conn;
    if (this.state.phase !== "approve" || !conn) return;
    conn.send(JSON.stringify({ t: "approved" }));
    this.link = new Link(conn, {
      onTransfers: (t) => {
        this.transfers = t;
        if (this.state.phase === "connected") this.set({ phase: "connected", transfers: t });
      },
      onEnded: (by) => {
        this.teardownPeer();
        this.set({ phase: "ended", by, transfers: this.transfers });
      },
    });
    this.set({ phase: "connected", transfers: [] });
  }

  decline() {
    if (this.state.phase !== "approve" && this.state.phase !== "connecting") return;
    this.teardown();
    this.start();
  }

  end() {
    if (this.link) this.link.end();
    else this.teardown();
  }

  dispose() {
    this.disposed = true;
    this.link?.end();
    this.teardown();
  }

  private newPin(notice?: string) {
    if (this.disposed) return;
    this.teardown();
    const gen = ++this.generation;
    const pin = this.pinSource();
    this.set({ phase: "starting" });
    const peer = this.createPeer(peerIdForPin(pin));
    this.peer = peer;

    peer.on("open", () => {
      if (gen !== this.generation) return;
      const expiresAt = this.clock.now() + DIRECT.pinTtlMs;
      this.set({ phase: "pin", pin, expiresAt, ...(notice ? { notice } : {}) });
      this.rotateTimer = setTimeout(() => {
        if (gen === this.generation && this.state.phase === "pin") this.start();
      }, DIRECT.pinTtlMs);
    });

    peer.on("error", (err) => {
      if (gen !== this.generation) return;
      if (err?.type === "unavailable-id") {
        // PIN collision: try another one.
        this.attempts += 1;
        if (this.attempts < DIRECT.maxPinAttempts) this.newPin(notice);
        else this.fail(MESSAGES.noPin);
        return;
      }
      // Once a device has connected, the signalling server is no longer needed.
      if (this.conn) return;
      this.fail(MESSAGES.server);
    });

    peer.on("connection", (conn) => {
      if (gen !== this.generation) return;
      // One device per PIN: refuse everyone after the first.
      if (this.conn || this.state.phase !== "pin") {
        conn.close();
        return;
      }
      this.accept(conn, gen);
    });
  }

  private accept(conn: ConnLike, gen: number) {
    this.conn = conn;
    this.clearRotate();
    this.set({ phase: "connecting" });
    this.connectTimer = setTimeout(() => {
      if (gen !== this.generation || conn.open) return;
      void logCandidateTypes(conn.peerConnection);
      this.fail(MESSAGES.connectTimeout);
    }, DIRECT.connectTimeoutMs);

    conn.on("open", () => {
      if (gen !== this.generation) return;
      this.clearConnectTimer();
      // Release the PIN on the signalling server: nobody else can reach this host now.
      this.peer?.disconnect();
      void peerNetworkOf(conn.peerConnection).then((network) => {
        if (gen === this.generation) this.updatePeer({ network });
      });
      void securityCodeFor(conn.peerConnection as RTCPeerConnection).then((code) => {
        if (gen !== this.generation) return;
        if (!code) return this.fail(MESSAGES.noCode);
        this.set({ phase: "approve", code, peer: this.peerDetails });
      });
    });

    conn.on("data", (data) => {
      if (gen !== this.generation) return;
      if (this.link) return this.link.receive(data);
      // Before approval the only message we accept is one `hello`; anything else is ignored.
      if (this.peerDetails.device) return;
      const device = parseHello(data);
      if (device) this.updatePeer({ device });
    });

    conn.on("close", () => {
      if (gen !== this.generation) return;
      if (this.link) return this.link.closed();
      // The guest left (or cancelled) before approval: show a fresh PIN.
      this.start(MESSAGES.peerLeft);
    });

    conn.on("error", () => undefined);
  }

  private updatePeer(part: Partial<PeerDetails>) {
    this.peerDetails = { ...this.peerDetails, ...part };
    if (this.state.phase === "approve") this.set({ ...this.state, peer: this.peerDetails });
  }

  private fail(message: string) {
    this.teardown();
    this.set({ phase: "error", message });
  }

  private clearRotate() {
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    this.rotateTimer = null;
  }

  private clearConnectTimer() {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private teardownPeer() {
    this.clearRotate();
    this.clearConnectTimer();
    const peer = this.peer;
    this.peer = null;
    peer?.destroy();
  }

  /** Drop the current peer, connection and session (bumps the generation so late events are ignored). */
  private teardown() {
    this.generation++;
    const conn = this.conn;
    this.conn = null;
    this.link = null;
    this.peerDetails = { device: null, network: null };
    conn?.close();
    this.teardownPeer();
  }

  private set(s: HostState) {
    this.state = s;
    if (!this.disposed) this.onState(s);
  }
}

// ---- guest ----

export type GuestState =
  | { phase: "enter"; error?: string }
  | { phase: "connecting" }
  | { phase: "waiting"; code: string }
  | { phase: "connected"; transfers: readonly Transfer[] }
  | { phase: "ended"; by: "self" | "peer"; transfers: readonly Transfer[] };

export class PinGuest {
  private peer: PeerLike | null = null;
  private conn: ConnLike | null = null;
  private link: Link | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;
  private transfers: readonly Transfer[] = [];
  state: GuestState = { phase: "enter" };

  constructor(
    private readonly createPeer: PeerFactory,
    private readonly onState: (s: GuestState) => void,
    private readonly device: () => DeviceInfo = currentDevice,
  ) {}

  get currentLink(): Link | null {
    return this.link;
  }

  connect(pin: string) {
    if (this.state.phase === "connecting" || this.state.phase === "waiting") return;
    this.teardown();
    const gen = ++this.generation;
    this.set({ phase: "connecting" });
    const peer = this.createPeer(undefined);
    this.peer = peer;

    this.timer = setTimeout(() => {
      if (gen !== this.generation || this.conn?.open) return;
      void logCandidateTypes(this.conn?.peerConnection);
      this.fail(MESSAGES.connectTimeout);
    }, DIRECT.connectTimeoutMs);

    peer.on("error", (err) => {
      if (gen !== this.generation) return;
      if (this.conn?.open) return; // signalling is no longer needed
      this.fail(err?.type === "peer-unavailable" ? MESSAGES.peerUnavailable : MESSAGES.server);
    });

    peer.on("open", () => {
      if (gen !== this.generation) return;
      const conn = peer.connect(peerIdForPin(pin), { reliable: true, serialization: "raw" });
      this.conn = conn;

      conn.on("open", () => {
        if (gen !== this.generation) return;
        this.clearTimer();
        peer.disconnect();
        // Tell the host what kind of device this is (shown on its approval screen).
        try {
          conn.send(JSON.stringify({ t: "hello", device: this.device() }));
        } catch {
          // closed already; the close handler reports it
        }
        void securityCodeFor(conn.peerConnection as RTCPeerConnection).then((code) => {
          if (gen !== this.generation) return;
          if (!code) return this.fail(MESSAGES.noCode);
          if (this.state.phase === "connecting") this.set({ phase: "waiting", code });
        });
      });

      conn.on("data", (data) => {
        if (gen !== this.generation) return;
        if (this.link) return this.link.receive(data);
        // Before approval the only message we accept is "approved".
        if (typeof data === "string" && parseControl(data)?.t === "approved") this.approved(conn);
      });

      conn.on("close", () => {
        if (gen !== this.generation) return;
        if (this.link) return this.link.closed();
        this.fail(MESSAGES.declined);
      });

      conn.on("error", () => undefined);
    });
  }

  cancel() {
    this.teardown();
    this.set({ phase: "enter" });
  }

  end() {
    if (this.link) this.link.end();
    else this.cancel();
  }

  dispose() {
    this.disposed = true;
    this.link?.end();
    this.teardown();
  }

  private approved(conn: ConnLike) {
    this.link = new Link(conn, {
      onTransfers: (t) => {
        this.transfers = t;
        if (this.state.phase === "connected") this.set({ phase: "connected", transfers: t });
      },
      onEnded: (by) => {
        this.clearTimer();
        this.peer?.destroy();
        this.peer = null;
        this.set({ phase: "ended", by, transfers: this.transfers });
      },
    });
    this.set({ phase: "connected", transfers: [] });
  }

  private fail(error: string) {
    this.teardown();
    this.set({ phase: "enter", error });
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private teardown() {
    this.generation++;
    this.clearTimer();
    const conn = this.conn;
    this.conn = null;
    this.link = null;
    conn?.close();
    const peer = this.peer;
    this.peer = null;
    peer?.destroy();
  }

  private set(s: GuestState) {
    this.state = s;
    if (!this.disposed) this.onState(s);
  }
}
