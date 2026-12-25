import { chunks, Reassembler } from "./chunker";
import type { ConnectionPath } from "./path";
import {
  checksumOf,
  DIRECT,
  newTransferId,
  parseControl,
  sha256Of,
  type ControlMessage,
  type Offer,
  type RejectReason,
} from "./protocol";
import { openMemorySink, storageReason, type FileSink, type OpenSink } from "./received-files";

/**
 * Sends and receives files and text over an approved direct connection
 * (docs/specs/07-direct-transfer.md). One transfer at a time per direction; the rest queue.
 * Files are read, hashed, stored and acknowledged in 4 MB segments, so neither side holds a
 * whole file in memory (docs/specs/13-local-transfer.md §13.4).
 * Knows nothing about PeerJS: it talks to a `DirectChannel`, so it can be tested in memory.
 */

export interface DirectChannel {
  send(data: string | Uint8Array<ArrayBuffer>): void;
  /** Bytes queued in the data channel and not yet sent. */
  bufferedAmount(): number;
  /** Resolves once the buffer drains below the low threshold (or the channel closes). */
  waitForDrain(): Promise<void>;
}

export type TransferStatus = "queued" | "sending" | "receiving" | "done" | "failed" | "cancelled";

export type Transfer = {
  id: string;
  direction: "out" | "in";
  kind: "file" | "text";
  name: string;
  mime?: string;
  size: number;
  bytes: number;
  status: TransferStatus;
  /** Text transfers: the text (both directions). */
  text?: string;
  /**
   * Received files: the verified bytes. Sent files: the user's own file, kept only so the
   * sender sees the same image preview (spec 12 §10.4). Never re-sent or re-read otherwise.
   */
  blob?: Blob;
  error?: string;
  createdAt: number;
};

type Outgoing = {
  transfer: Transfer;
  file?: File;
  text?: string;
  /** What the receiver reported so far. */
  acked: number;
  received: boolean;
  rejected: RejectReason | null;
};

type Incoming = {
  transfer: Transfer;
  received: number;
  segment: Reassembler | null;
  digests: Uint8Array[];
  sink: FileSink | null;
  /** Opening, writing and finishing, strictly in order. */
  work: Promise<void>;
  failed: boolean;
};

export type SessionEvents = {
  onChange: (transfers: readonly Transfer[]) => void;
  onBye?: (reason?: "not-local") => void;
  onPath?: (path: ConnectionPath | null) => void;
};

/** Shown on the sender when the other device refuses a transfer. */
const REJECTED: Record<RejectReason, string> = {
  size: "Over 10 MB. Bigger files need both devices on the same Wi-Fi",
  space: "The other device doesn't have enough free space",
  storage: "The other device couldn't store it",
  corrupt: "Check failed: the data was corrupted",
};

const FAILED_HERE: Record<"space" | "storage", string> = {
  space: "Not enough free space on this device",
  storage: "Couldn't store it on this device",
};

const CLOSED = { status: "failed", error: "Connection closed" } as const;

const PROGRESS_EMIT_MS = 100;

export class TransferSession {
  private transfers: Transfer[] = [];
  private queue: Outgoing[] = [];
  private sending: Outgoing | null = null;
  private cancelled = new Set<string>();
  private incoming: Incoming | null = null;
  private closed = false;
  private lastEmit = 0;
  /** Wakes the send loop while it waits for the receiver. */
  private wakeSender: (() => void) | null = null;
  /** True while the connection is local: no size limits (D-059). Set by the connection layer. */
  unlimited = false;

  constructor(
    private readonly channel: DirectChannel,
    private readonly events: SessionEvents,
    private readonly openSink: OpenSink = openMemorySink,
  ) {}

  get list(): readonly Transfer[] {
    return this.transfers;
  }

  /** Queue a file. Returns an error message instead when it can't be sent. */
  sendFile(file: File): string | null {
    if (!this.unlimited && file.size > DIRECT.maxFileBytes) {
      return `${file.name} is over 10 MB. To send bigger files, put both devices on the same Wi-Fi.`;
    }
    const transfer = this.add({
      direction: "out",
      kind: "file",
      name: file.name.slice(0, 255) || "file",
      mime: file.type ? file.type.slice(0, 255) : undefined,
      size: file.size,
      blob: file,
    });
    this.queue.push({ transfer, file, acked: 0, received: false, rejected: null });
    void this.pump();
    return null;
  }

  sendText(text: string): string | null {
    const size = new TextEncoder().encode(text).byteLength;
    if (size === 0) return "Type something to send.";
    if (size > DIRECT.maxTextBytes) {
      // Too long to show as text; without a size limit it goes as a file.
      if (this.unlimited) return this.sendFile(new File([text], "text.txt", { type: "text/plain" }));
      return "That text is too long to send (500 KB max).";
    }
    const transfer = this.add({ direction: "out", kind: "text", name: "Text", size, text });
    this.queue.push({ transfer, text, acked: 0, received: false, rejected: null });
    void this.pump();
    return null;
  }

  /** Cancel an outgoing transfer that is queued or being sent. */
  cancel(id: string): void {
    const queued = this.queue.findIndex((o) => o.transfer.id === id);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
      this.update(id, { status: "cancelled" });
      return;
    }
    if (this.sending?.transfer.id === id) {
      this.cancelled.add(id);
      this.wakeSender?.();
    }
  }

  /** Feed one message from the channel. */
  receive(data: unknown): void {
    if (this.closed) return;
    if (typeof data === "string") {
      const msg = parseControl(data);
      if (msg) this.onControl(msg);
      return;
    }
    if (data instanceof ArrayBuffer || data instanceof Uint8Array) this.onChunk(data);
    // Anything else (e.g. Blob from a misbehaving peer) is ignored.
  }

  /** The channel closed: anything unfinished fails, except what has fully arrived. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.transfers) {
      if (t.status === "queued" || t.status === "sending") this.update(t.id, CLOSED);
    }
    this.queue = [];
    if (this.incoming) this.dropIncoming(this.incoming, CLOSED);
    this.wakeSender?.();
    this.emit(true);
  }

  // ---- outgoing ----

  private async pump(): Promise<void> {
    if (this.sending || this.closed) return;
    const next = this.queue.shift();
    if (!next) return;
    this.sending = next;
    try {
      await this.sendOne(next);
    } catch {
      if (!this.closed) this.update(next.transfer.id, { status: "failed", error: "Couldn't send" });
    } finally {
      this.sending = null;
      this.cancelled.delete(next.transfer.id);
    }
    void this.pump();
  }

  private async sendOne(out: Outgoing): Promise<void> {
    const { transfer, file, text } = out;
    const { id, size } = transfer;
    this.update(id, { status: "sending" });

    if (transfer.kind === "text" && text !== undefined && size <= DIRECT.inlineTextBytes) {
      this.sendControl({ t: "offer", id, kind: "text", size, text });
      this.update(id, { status: "done", bytes: size });
      return;
    }

    const source: Blob = file ?? new Blob([text ?? ""]);
    const offer: Offer =
      transfer.kind === "text"
        ? { t: "offer", id, kind: "text", size }
        : { t: "offer", id, kind: "file", name: transfer.name, mime: transfer.mime, size };
    this.sendControl(offer);

    const digests: Uint8Array[] = [];
    let sent = 0;
    while (sent < size) {
      const end = Math.min(sent + DIRECT.segmentBytes, size);
      let segment: Uint8Array<ArrayBuffer> | null = null;
      try {
        segment = new Uint8Array(await source.slice(sent, end).arrayBuffer());
      } catch {
        // handled below: the file was moved, deleted or changed after it was picked
      }
      if (this.closed) return;
      if (segment?.byteLength !== end - sent) {
        this.sendControl({ t: "cancel", id });
        this.update(id, { status: "failed", error: "Couldn't read the file. Did it change or move?" });
        return;
      }
      const digest = sha256Of(segment);
      for (const chunk of chunks(segment)) {
        await this.waitForReceiver(out, () => sent + chunk.byteLength - out.acked <= DIRECT.windowBytes);
        if (this.channel.bufferedAmount() > DIRECT.bufferedHighWater) await this.channel.waitForDrain();
        if (this.stopSending(out)) return;
        this.channel.send(chunk);
        sent += chunk.byteLength;
        this.update(id, { bytes: sent }, false);
      }
      digests.push(await digest);
    }
    const sha256 = await checksumOf(digests);
    if (this.stopSending(out)) return;
    this.sendControl({ t: "done", id, sha256 });
    // Too late to cancel now: the receiver has everything.
    await this.waitForReceiver(out, () => out.received, false);
    if (this.closed) return;
    if (out.rejected) this.update(id, { status: "failed", error: REJECTED[out.rejected] });
    else this.update(id, { status: "done", bytes: size });
  }

  /** Waits until `ready`, or until sending has to stop (closed, refused, cancelled). */
  private async waitForReceiver(out: Outgoing, ready: () => boolean, cancellable = true): Promise<void> {
    while (!ready() && !this.closed && !out.rejected && !(cancellable && this.cancelled.has(out.transfer.id))) {
      await new Promise<void>((resolve) => (this.wakeSender = resolve));
      this.wakeSender = null;
    }
  }

  private stopSending({ transfer: { id }, rejected }: Outgoing): boolean {
    if (this.closed) return true;
    if (rejected) {
      this.update(id, { status: "failed", error: REJECTED[rejected] });
      return true;
    }
    if (this.cancelled.has(id)) {
      this.sendControl({ t: "cancel", id });
      this.update(id, { status: "cancelled" });
      return true;
    }
    return false;
  }

  private sendControl(msg: ControlMessage): void {
    this.channel.send(JSON.stringify(msg));
  }

  // ---- incoming ----

  private onControl(msg: ControlMessage): void {
    switch (msg.t) {
      case "offer":
        return this.onOffer(msg);
      case "done": {
        const cur = this.incoming;
        if (!cur || cur.transfer.id !== msg.id) return;
        // From here on nothing more is needed from the sender, so closing doesn't stop it.
        this.incoming = null;
        cur.work = cur.work.then(() => this.finish(cur, msg.sha256)).catch((e) => this.storeFailed(cur, e));
        return;
      }
      case "cancel":
        if (this.incoming?.transfer.id === msg.id) this.dropIncoming(this.incoming, { status: "cancelled" });
        return;
      case "ack":
      case "received":
      case "reject": {
        const out = this.sending;
        if (out?.transfer.id !== msg.id) return;
        if (msg.t === "ack") out.acked = Math.max(out.acked, Math.min(msg.bytes, out.transfer.size));
        else if (msg.t === "received") out.received = true;
        else out.rejected = msg.reason;
        this.wakeSender?.();
        return;
      }
      case "path":
        this.events.onPath?.(msg.path);
        return;
      case "bye":
        this.events.onBye?.(msg.reason);
        return;
      case "approved":
        return; // handled by the connection layer before the session exists
    }
  }

  private onOffer(offer: Offer): void {
    if (this.transfers.some((t) => t.id === offer.id)) return; // replayed id
    // The sender moved on without finishing the previous one.
    if (this.incoming) this.dropIncoming(this.incoming, { status: "failed", error: "Interrupted" });
    if (offer.kind === "file" && !this.unlimited && offer.size > DIRECT.maxFileBytes) {
      this.sendControl({ t: "reject", id: offer.id, reason: "size" });
      return;
    }
    if (offer.kind === "text" && offer.text !== undefined) {
      this.add({ id: offer.id, direction: "in", kind: "text", name: "Text", size: offer.size, bytes: offer.size, status: "done", text: offer.text });
      return;
    }
    const transfer = this.add({
      id: offer.id,
      direction: "in",
      kind: offer.kind,
      name: offer.kind === "file" ? offer.name : "Text",
      mime: offer.kind === "file" ? offer.mime : undefined,
      size: offer.size,
      status: "receiving",
    });
    const cur: Incoming = {
      transfer,
      received: 0,
      segment: null,
      digests: [],
      sink: null,
      work: Promise.resolve(),
      failed: false,
    };
    this.incoming = cur;
    cur.work = this.openSink(offer.size)
      .then(async (sink) => {
        if (cur.failed) return sink.abort();
        cur.sink = sink;
      })
      .catch((e) => this.storeFailed(cur, e));
  }

  private onChunk(chunk: ArrayBuffer | Uint8Array): void {
    const cur = this.incoming;
    if (!cur) return;
    let bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    const { id, size } = cur.transfer;
    if (cur.received + bytes.byteLength > size) {
      // More bytes than declared in the offer.
      this.sendControl({ t: "reject", id, reason: "corrupt" });
      this.dropIncoming(cur, { status: "failed", error: "Size didn't match" });
      return;
    }
    while (bytes.byteLength > 0) {
      const segment = (cur.segment ??= new Reassembler(Math.min(DIRECT.segmentBytes, size - cur.received)));
      const part = bytes.subarray(0, segment.size - segment.bytesReceived);
      segment.push(part);
      cur.received += part.byteLength;
      bytes = bytes.subarray(part.byteLength);
      if (segment.complete) {
        cur.segment = null;
        const stored = cur.received;
        cur.work = cur.work.then(() => this.store(cur, segment.buffer, stored)).catch((e) => this.storeFailed(cur, e));
      }
    }
    this.update(id, { bytes: cur.received }, false);
  }

  private async store(cur: Incoming, segment: Uint8Array<ArrayBuffer>, stored: number): Promise<void> {
    if (cur.failed || !cur.sink) return;
    const [digest] = await Promise.all([sha256Of(segment), cur.sink.write(segment)]);
    cur.digests.push(digest);
    if (!cur.failed && !this.closed) this.sendControl({ t: "ack", id: cur.transfer.id, bytes: stored });
  }

  /** Everything is stored: verify, then hand over the file or text. */
  private async finish(cur: Incoming, sha256: string): Promise<void> {
    if (cur.failed || !cur.sink) return;
    const { id, kind, mime, size } = cur.transfer;
    const missing = cur.received !== size;
    if (missing || (await checksumOf(cur.digests)) !== sha256) {
      if (!this.closed) this.sendControl({ t: "reject", id, reason: "corrupt" });
      const error = missing ? "Some data went missing" : "Check failed: the data was corrupted";
      this.dropIncoming(cur, { status: "failed", error });
      return;
    }
    const blob = await cur.sink.finish(safeMime(mime));
    this.update(id, kind === "text" ? { status: "done", text: await blob.text() } : { status: "done", blob });
    if (!this.closed) this.sendControl({ t: "received", id });
  }

  private storeFailed(cur: Incoming, e: unknown): void {
    if (cur.failed) return;
    const reason = storageReason(e);
    if (!this.closed) this.sendControl({ t: "reject", id: cur.transfer.id, reason });
    this.dropIncoming(cur, { status: "failed", error: FAILED_HERE[reason] });
  }

  /** Give up on an incoming transfer and discard what was stored of it. */
  private dropIncoming(cur: Incoming, patch: Partial<Transfer>): void {
    if (cur.failed) return;
    cur.failed = true;
    if (this.incoming === cur) this.incoming = null;
    void cur.sink?.abort().catch(() => undefined);
    this.update(cur.transfer.id, patch);
  }

  // ---- state ----

  private add(t: Partial<Transfer> & Pick<Transfer, "direction" | "kind" | "name" | "size">): Transfer {
    const transfer: Transfer = { id: newTransferId(), bytes: 0, status: "queued", createdAt: Date.now(), ...t };
    this.transfers = [transfer, ...this.transfers];
    this.emit(true);
    return transfer;
  }

  private update(id: string, patch: Partial<Transfer>, force = true): void {
    this.transfers = this.transfers.map((t) => (t.id === id ? { ...t, ...patch } : t));
    this.emit(force);
  }

  private emit(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastEmit < PROGRESS_EMIT_MS) return;
    this.lastEmit = now;
    this.events.onChange(this.transfers);
  }
}

/** Received files never get an active type: HTML/SVG/JS are saved as plain bytes. */
function safeMime(mime: string | undefined): string {
  if (!mime) return "application/octet-stream";
  if (/^image\/(png|jpeg|gif|webp|avif|heic|heif)$/.test(mime)) return mime;
  if (/^(application\/pdf|video\/mp4|audio\/mpeg)$/.test(mime)) return mime;
  return "application/octet-stream";
}
