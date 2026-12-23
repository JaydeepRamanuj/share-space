import { chunks, Reassembler } from "./chunker";
import { DIRECT, newTransferId, parseControl, sha256HexOf, type ControlMessage, type Offer } from "./protocol";

/**
 * Sends and receives files and text over an approved direct connection
 * (docs/specs/07-direct-transfer.md). One transfer at a time per direction; the rest queue.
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

type Outgoing = { transfer: Transfer; file?: File; text?: string };

type Incoming = { transfer: Transfer; reassembler: Reassembler };

export type SessionEvents = {
  onChange: (transfers: readonly Transfer[]) => void;
  onBye?: () => void;
};

const PROGRESS_EMIT_MS = 100;

export class TransferSession {
  private transfers: Transfer[] = [];
  private queue: Outgoing[] = [];
  private sending: Outgoing | null = null;
  private cancelled = new Set<string>();
  private incoming: Incoming | null = null;
  private closed = false;
  private lastEmit = 0;

  constructor(
    private readonly channel: DirectChannel,
    private readonly events: SessionEvents,
  ) {}

  get list(): readonly Transfer[] {
    return this.transfers;
  }

  /** Queue a file. Returns an error message instead when it can't be sent. */
  sendFile(file: File): string | null {
    if (file.size > DIRECT.maxFileBytes) return `${file.name} is over the 10 MB limit.`;
    const transfer = this.add({
      direction: "out",
      kind: "file",
      name: file.name.slice(0, 255) || "file",
      mime: file.type ? file.type.slice(0, 255) : undefined,
      size: file.size,
      blob: file,
    });
    this.queue.push({ transfer, file });
    void this.pump();
    return null;
  }

  sendText(text: string): string | null {
    const size = new TextEncoder().encode(text).byteLength;
    if (size === 0) return "Type something to send.";
    if (size > DIRECT.maxTextBytes) return "That text is too long to send (500 KB max).";
    const transfer = this.add({ direction: "out", kind: "text", name: "Text", size, text });
    this.queue.push({ transfer, text });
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
    if (this.sending?.transfer.id === id) this.cancelled.add(id);
  }

  /** Feed one message from the channel. */
  receive(data: unknown): void {
    if (this.closed) return;
    if (typeof data === "string") {
      const msg = parseControl(data);
      if (msg) void this.onControl(msg);
      return;
    }
    if (data instanceof ArrayBuffer || data instanceof Uint8Array) this.onChunk(data);
    // Anything else (e.g. Blob from a misbehaving peer) is ignored.
  }

  /** The channel closed: anything unfinished fails. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.transfers) {
      if (t.status === "queued" || t.status === "sending" || t.status === "receiving") {
        t.status = "failed";
        t.error = "Connection closed";
      }
    }
    this.queue = [];
    this.incoming = null;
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

  private async sendOne({ transfer, file, text }: Outgoing): Promise<void> {
    const id = transfer.id;
    this.update(id, { status: "sending" });

    if (transfer.kind === "text" && text !== undefined && transfer.size <= DIRECT.inlineTextBytes) {
      this.sendControl({ t: "offer", id, kind: "text", size: transfer.size, text });
      this.update(id, { status: "done", bytes: transfer.size });
      return;
    }

    const bytes: Uint8Array<ArrayBuffer> =
      transfer.kind === "text"
        ? new TextEncoder().encode(text ?? "")
        : new Uint8Array(await (file as File).arrayBuffer());
    if (bytes.byteLength !== transfer.size) {
      // The file changed on disk after it was picked.
      this.update(id, { status: "failed", error: "The file changed while sending" });
      return;
    }
    const sha256 = await sha256HexOf(bytes);
    if (this.closed) return;

    const offer: Offer =
      transfer.kind === "text"
        ? { t: "offer", id, kind: "text", size: transfer.size }
        : { t: "offer", id, kind: "file", name: transfer.name, mime: transfer.mime, size: transfer.size };
    this.sendControl(offer);

    let sent = 0;
    for (const chunk of chunks(bytes)) {
      if (this.closed) return;
      if (this.cancelled.has(id)) {
        this.sendControl({ t: "cancel", id });
        this.update(id, { status: "cancelled" });
        return;
      }
      if (this.channel.bufferedAmount() > DIRECT.bufferedHighWater) await this.channel.waitForDrain();
      if (this.closed) return;
      this.channel.send(chunk);
      sent += chunk.byteLength;
      this.update(id, { bytes: sent }, false);
    }
    this.sendControl({ t: "done", id, sha256 });
    this.update(id, { status: "done", bytes: transfer.size });
  }

  private sendControl(msg: ControlMessage): void {
    this.channel.send(JSON.stringify(msg));
  }

  // ---- incoming ----

  private async onControl(msg: ControlMessage): Promise<void> {
    switch (msg.t) {
      case "offer":
        return this.onOffer(msg);
      case "done": {
        const cur = this.incoming;
        if (!cur || cur.transfer.id !== msg.id) return;
        this.incoming = null;
        const t = cur.transfer;
        if (!cur.reassembler.complete) {
          this.update(t.id, { status: "failed", error: "Some data went missing" });
          return;
        }
        const actual = await sha256HexOf(cur.reassembler.buffer);
        if (actual !== msg.sha256) {
          this.update(t.id, { status: "failed", error: "Check failed: the data was corrupted" });
          return;
        }
        if (t.kind === "text") {
          this.update(t.id, { status: "done", text: new TextDecoder().decode(cur.reassembler.buffer) });
        } else {
          this.update(t.id, { status: "done", blob: new Blob([cur.reassembler.buffer], { type: safeMime(t.mime) }) });
        }
        return;
      }
      case "cancel":
        if (this.incoming?.transfer.id === msg.id) {
          this.update(msg.id, { status: "cancelled" });
          this.incoming = null;
        }
        return;
      case "bye":
        this.events.onBye?.();
        return;
      case "approved":
        return; // handled by the connection layer before the session exists
    }
  }

  private onOffer(offer: Offer): void {
    if (this.transfers.some((t) => t.id === offer.id)) return; // replayed id
    if (this.incoming) {
      // The sender moved on without finishing the previous one.
      this.update(this.incoming.transfer.id, { status: "failed", error: "Interrupted" });
      this.incoming = null;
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
    this.incoming = { transfer, reassembler: new Reassembler(offer.size) };
  }

  private onChunk(chunk: ArrayBuffer | Uint8Array): void {
    const cur = this.incoming;
    if (!cur) return;
    try {
      cur.reassembler.push(chunk);
    } catch {
      // More bytes than declared in the offer.
      this.update(cur.transfer.id, { status: "failed", error: "Size didn't match" });
      this.incoming = null;
      return;
    }
    this.update(cur.transfer.id, { bytes: cur.reassembler.bytesReceived }, false);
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
