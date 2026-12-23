import { DIRECT } from "./protocol";

/** Split bytes into `chunkBytes` views (no copy). Empty input gives no chunks. */
export function* chunks(data: Uint8Array<ArrayBuffer>, chunkBytes: number = DIRECT.chunkBytes) {
  for (let off = 0; off < data.byteLength; off += chunkBytes) {
    yield data.subarray(off, Math.min(off + chunkBytes, data.byteLength));
  }
}

export function chunkCount(size: number, chunkBytes: number = DIRECT.chunkBytes): number {
  return Math.ceil(size / chunkBytes);
}

/**
 * Collects the chunks of one incoming transfer into a pre-sized buffer. Throws when more
 * bytes arrive than the offer declared; `complete` says whether exactly `size` arrived.
 */
export class Reassembler {
  readonly buffer: Uint8Array<ArrayBuffer>;
  private received = 0;

  constructor(readonly size: number) {
    this.buffer = new Uint8Array(new ArrayBuffer(size));
  }

  push(chunk: ArrayBuffer | Uint8Array): void {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    if (this.received + bytes.byteLength > this.size) {
      throw new RangeError("More bytes than the offer declared");
    }
    this.buffer.set(bytes, this.received);
    this.received += bytes.byteLength;
  }

  get bytesReceived(): number {
    return this.received;
  }

  get complete(): boolean {
    return this.received === this.size;
  }
}
