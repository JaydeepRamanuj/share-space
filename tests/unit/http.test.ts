import { describe, expect, it } from "vitest";
import { z } from "@/lib/zod";
import { HttpError, readJson } from "@/lib/server/http";

const schema = z.object({ a: z.number() }).strict();

function streamed(text: string): Request {
  // A chunked body with no Content-Length header.
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += 1024) c.enqueue(bytes.slice(i, i + 1024));
      c.close();
    },
  });
  return new Request("http://localhost/x", { method: "POST", body, duplex: "half" } as RequestInit);
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof HttpError ? e.code : "other";
  }
}

describe("readJson", () => {
  it("parses a small strict body", async () => {
    await expect(readJson(streamed('{"a":1}'), schema)).resolves.toEqual({ a: 1 });
  });

  it("rejects extra keys and bad JSON with 400", async () => {
    expect(await codeOf(readJson(streamed('{"a":1,"b":2}'), schema))).toBe("bad_request");
    expect(await codeOf(readJson(streamed("{"), schema))).toBe("bad_request");
  });

  it("refuses a large declared Content-Length before reading", async () => {
    const req = new Request("http://localhost/x", {
      method: "POST",
      body: '{"a":1}',
      headers: { "content-length": "999999" },
    });
    expect(await codeOf(readJson(req, schema))).toBe("too_large");
  });

  it("refuses a chunked body that grows past the cap", async () => {
    const big = JSON.stringify({ a: 1, pad: "x".repeat(20_000) });
    expect(await codeOf(readJson(streamed(big), schema, 8 * 1024))).toBe("too_large");
  });
});
