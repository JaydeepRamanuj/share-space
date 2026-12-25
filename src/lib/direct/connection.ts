import { DIRECT, generatePin, parseControl, peerIdForPin, type ControlMessage } from "./protocol";
import { currentDevice, parseHello, peerNetworkOf, type DeviceInfo, type PeerNetwork } from "./device-info";
import { combinePaths, watchPath, type ConnectionPath } from "./path";
import { ReceivedFiles } from "./received-files";
import { securityCodeFor } from "./sas";
import { TransferSession, type DirectChannel, type Transfer } from "./transfer-session";

/**
 * Host (PIN) and guest (enter PIN) connection flows (docs/specs/07-direct-transfer.md).
 * PeerJS is injected through a small structural interface so the flows can be unit-tested
 * with fake peers and fake timers. Before the host approves, the only messages are the guest's
 * `hello` (its device type, spec 12 §Phase 14) and `path` (how it sees the connection, spec 13),
 * and the host's `approved` or a refusal (`bye` with a reason).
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

/**
 * Creates a PeerJS peer. `id` undefined = let the server assign one (guest). `localOnly`: use
 * no STUN or TURN servers ("Same Wi-Fi only").
 */
export type PeerFactory = (id: string | undefined, opts?: { localOnly?: boolean }) => PeerLike;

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
  notLocal:
    "These devices aren't on the same local network, or the Wi-Fi blocks devices from reaching each other (common on guest Wi-Fi).",
  notLocalGuest: "The phone only accepts devices on the same Wi-Fi. Connect both to the same network and try again.",
  noCode: "Couldn't create a security code for this connection. Try again.",
} as const;

// ---- shared: the approved session over a PeerJS connection ----

export type LinkEvents = {
  onTransfers: (transfers: readonly Transfer[]) => void;
  /** The session ended: `"self"` after End session, `"peer"` when the other side left. */
  onEnded: (by: "self" | "peer", reason?: EndReason) => void;
  /** The other device sent its `path`. */
  onPath: (path: ConnectionPath | null) => void;
};

/** `not-local`: "Same Wi-Fi only" is on and the connection isn't local. */
type EndReason = "not-local";

/** Time for a last message to leave before the connection is closed. */
const CLOSE_DELAY_MS = 200;

function trySend(conn: ConnLike, msg: ControlMessage) {
  try {
    conn.send(JSON.stringify(msg));
  } catch {
    // already closed; the close handler reports it
  }
}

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
  /** Received files, kept until the page or session is left. */
  readonly files = new ReceivedFiles();
  private ended = false;

  constructor(
    private readonly conn: ConnLike,
    private readonly events: LinkEvents,
  ) {
    this.session = new TransferSession(
      channelFor(conn),
      {
        onChange: events.onTransfers,
        onBye: (reason) => this.finish("peer", reason),
        onPath: events.onPath,
      },
      this.files.open,
    );
  }

  /** The connection's path is known: a local one has no size limit (D-059). */
  setPath(path: ConnectionPath) {
    this.session.unlimited = path === "local";
  }

  receive(data: unknown) {
    this.session.receive(data);
  }

  /** The connection closed underneath us. */
  closed() {
    this.finish("peer");
  }

  /** End session: tell the other side, then close. */
  end(reason?: EndReason) {
    if (this.ended) return;
    if (reason === "not-local" && (this.conn.dataChannel?.bufferedAmount ?? 0) > 0) {
      // Queued data would still leave the network ahead of the bye: drop it.
      this.conn.close();
    } else {
      trySend(this.conn, { t: "bye", ...(reason ? { reason } : {}) });
      setTimeout(() => this.conn.close(), CLOSE_DELAY_MS);
    }
    this.finish("self", reason);
  }

  private finish(by: "self" | "peer", reason?: EndReason) {
    if (this.ended) return;
    this.ended = true;
    this.session.close();
    if (by === "peer") this.conn.close();
    this.events.onEnded(by, reason);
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

/** An approved session, the same on both devices. `path` is missing while it isn't known. */
type SessionState =
  | { phase: "connected"; transfers: readonly Transfer[]; path?: ConnectionPath }
  | { phase: "ended"; by: "self" | "peer"; transfers: readonly Transfer[]; notLocal?: true };

function endedState(by: "self" | "peer", transfers: readonly Transfer[], reason?: EndReason): SessionState {
  return { phase: "ended", by, transfers, ...(reason ? { notLocal: true as const } : {}) };
}

export type HostState =
  | { phase: "starting" }
  | { phase: "pin"; pin: string; expiresAt: number; notice?: string }
  | { phase: "connecting" }
  | { phase: "approve"; code: string; peer: PeerDetails; path?: ConnectionPath }
  | SessionState
  /** `notLocal`: refused by "Same Wi-Fi only". */
  | { phase: "error"; message: string; notLocal?: true };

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
  private code: string | null = null;
  private localOnly = false;
  /** How each device sees the connection right now, and the last known combined answer. */
  private ownPath: ConnectionPath | null = null;
  private guestPath: ConnectionPath | null = null;
  private path: ConnectionPath | undefined;
  /** When the path was last known to be local (or the connection opened). */
  private lastLocalAt = 0;
  private stopWatching: (() => void) | null = null;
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

  /** "Same Wi-Fi only". The ICE servers are fixed per peer, so a change makes a new PIN. */
  setLocalOnly(on: boolean) {
    if (on === this.localOnly) return;
    this.localOnly = on;
    if (this.peer && (this.state.phase === "pin" || this.state.phase === "starting")) this.start();
  }

  get currentLink(): Link | null {
    return this.link;
  }

  approve() {
    const conn = this.conn;
    if (this.state.phase !== "approve" || !conn) return;
    trySend(conn, { t: "approved" });
    const link = new Link(conn, {
      onTransfers: (t) => {
        if (this.link !== link) return; // an earlier session finishing late
        this.transfers = t;
        if (this.state.phase === "connected" || this.state.phase === "ended") this.set({ ...this.state, transfers: t });
      },
      onEnded: (by, reason) => {
        this.stopWatching?.();
        this.teardownPeer();
        this.set(endedState(by, this.transfers, reason));
      },
      onPath: (p) => {
        this.guestPath = p;
        this.checkPath();
      },
    });
    this.link = link;
    this.transfers = [];
    if (this.path) {
      link.setPath(this.path);
      trySend(conn, { t: "path", path: this.path });
    }
    this.set({ phase: "connected", transfers: [], ...(this.path ? { path: this.path } : {}) });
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
    const peer = this.createPeer(peerIdForPin(pin), { localOnly: this.localOnly });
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
      if (this.localOnly) this.failNotLocal();
      else this.fail(MESSAGES.connectTimeout);
    }, DIRECT.connectTimeoutMs);

    conn.on("open", () => {
      if (gen !== this.generation) return;
      this.clearConnectTimer();
      this.lastLocalAt = this.clock.now();
      this.stopWatching = watchPath(conn.peerConnection, (p) => {
        if (gen !== this.generation) return;
        this.ownPath = p;
        this.checkPath();
      });
      // Release the PIN on the signalling server: nobody else can reach this host now.
      this.peer?.disconnect();
      void peerNetworkOf(conn.peerConnection).then((network) => {
        if (gen === this.generation) this.updatePeer({ network });
      });
      void securityCodeFor(conn.peerConnection as RTCPeerConnection).then((code) => {
        if (gen !== this.generation) return;
        if (!code) return this.fail(MESSAGES.noCode);
        this.code = code;
        this.askApproval();
      });
    });

    conn.on("data", (data) => {
      if (gen !== this.generation) return;
      if (this.link) return this.link.receive(data);
      // Before approval we accept one `hello` and the guest's `path`; anything else is ignored.
      const msg = typeof data === "string" ? parseControl(data) : null;
      if (msg?.t === "path") {
        this.guestPath = msg.path;
        return this.checkPath();
      }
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

  /** Shows the approval screen once there is a code and, with "Same Wi-Fi only", a local path. */
  private askApproval() {
    if (this.state.phase !== "connecting" || !this.code) return;
    if (this.localOnly && combinePaths(this.ownPath, this.guestPath) !== "local") return;
    this.set({
      phase: "approve",
      code: this.code,
      peer: this.peerDetails,
      ...(this.path ? { path: this.path } : {}),
    });
  }

  /** Runs on every path check (each second, and on changes): label it and enforce the switch. */
  private checkPath() {
    const phase = this.state.phase;
    if (phase !== "connecting" && phase !== "approve" && phase !== "connected") return;
    const path = combinePaths(this.ownPath, this.guestPath);
    if (path === "local") this.lastLocalAt = this.clock.now();
    if (this.localOnly && path !== "local") {
      const tooLong = this.clock.now() - this.lastLocalAt >= DIRECT.localPathTimeoutMs;
      // ICE may start on another path and move to the local one, so allow time at first.
      if (tooLong || (path !== null && phase !== "connecting")) {
        if (this.link) this.link.end("not-local");
        else this.failNotLocal();
        return;
      }
    }
    if (path && path !== this.path) {
      this.path = path;
      if (this.link && this.conn) {
        this.link.setPath(path);
        trySend(this.conn, { t: "path", path });
      }
      if (this.state.phase === "approve" || this.state.phase === "connected") this.set({ ...this.state, path });
    }
    this.askApproval();
  }

  private failNotLocal() {
    const conn = this.conn;
    if (conn?.open) {
      // Let the guest know why before the connection closes.
      trySend(conn, { t: "bye", reason: "not-local" });
      this.conn = null;
      const peer = this.peer;
      this.peer = null;
      setTimeout(() => {
        conn.close();
        peer?.destroy();
      }, CLOSE_DELAY_MS);
    }
    this.teardown();
    this.set({ phase: "error", message: MESSAGES.notLocal, notLocal: true });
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
    this.link?.files.release();
    this.link = null;
    this.peerDetails = { device: null, network: null };
    this.stopWatching?.();
    this.stopWatching = null;
    this.code = null;
    this.ownPath = null;
    this.guestPath = null;
    this.path = undefined;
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
  | SessionState;

export class PinGuest {
  private peer: PeerLike | null = null;
  private conn: ConnLike | null = null;
  private link: Link | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;
  private transfers: readonly Transfer[] = [];
  private stopWatching: (() => void) | null = null;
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
        // And how this side sees the connection: the host may not be able to tell (spec 13).
        let reported: ConnectionPath | null = null;
        this.stopWatching = watchPath(conn.peerConnection, (path) => {
          if (gen !== this.generation || path === reported) return;
          reported = path;
          trySend(conn, { t: "path", path });
        });
        void securityCodeFor(conn.peerConnection as RTCPeerConnection).then((code) => {
          if (gen !== this.generation) return;
          if (!code) return this.fail(MESSAGES.noCode);
          if (this.state.phase === "connecting") this.set({ phase: "waiting", code });
        });
      });

      conn.on("data", (data) => {
        if (gen !== this.generation) return;
        if (this.link) return this.link.receive(data);
        // Before approval we accept only "approved" or a refusal with a reason.
        const msg = typeof data === "string" ? parseControl(data) : null;
        if (msg?.t === "approved") this.approved(conn);
        else if (msg?.t === "bye" && msg.reason) this.fail(MESSAGES.notLocalGuest);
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
    const link = new Link(conn, {
      onTransfers: (t) => {
        if (this.link !== link) return; // an earlier session finishing late
        this.transfers = t;
        if (this.state.phase === "connected" || this.state.phase === "ended") this.set({ ...this.state, transfers: t });
      },
      onEnded: (by, reason) => {
        this.clearTimer();
        this.stopWatching?.();
        this.peer?.destroy();
        this.peer = null;
        this.set(endedState(by, this.transfers, reason));
      },
      // The host combines both views; both devices use its answer.
      onPath: (path) => {
        if (!path || this.state.phase !== "connected") return;
        link.setPath(path);
        this.set({ ...this.state, path });
      },
    });
    this.link = link;
    this.transfers = [];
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
    this.link?.files.release();
    this.link = null;
    this.stopWatching?.();
    this.stopWatching = null;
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
