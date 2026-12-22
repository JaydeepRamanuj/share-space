import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "@/lib/zod";
import { ConfigError } from "@/lib/env";
import type { ErrorCode } from "@/lib/validation";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  gone: 410,
  too_large: 413,
  rate_limited: 429,
  internal: 500,
};

const NO_STORE = { "Cache-Control": "no-store" };

export class HttpError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

export function errorResponse(code: ErrorCode, message: string, headers: Record<string, string> = {}) {
  return json({ error: { code, message } }, STATUS[code], headers);
}

/** Wrap a route handler: HttpError → JSON error; Next.js internals rethrown; anything else → 500 without details. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      // Next.js control-flow errors (e.g. the build-time prerender bail-out of a GET that
      // reads the request) must reach Next.js, not become a 500.
      unstable_rethrow(err);
      if (err instanceof HttpError) return errorResponse(err.code, err.message, err.headers);
      if (err instanceof ConfigError) {
        // Config messages name variables and drivers only, never values.
        console.error("Configuration error:", err.message);
      } else {
        // Log the error type only: messages could include request data.
        console.error("Unhandled route error:", err instanceof Error ? err.name : typeof err);
      }
      return errorResponse("internal", "Something went wrong. Try again.");
    }
  };
}

/** Default cap for small JSON request bodies (create room, sign and verify upload). */
export const MAX_JSON_BODY_BYTES = 8 * 1024;

/**
 * Read a request body as text, refusing (413) anything over `maxBytes` before it is parsed.
 * Checks the declared Content-Length first, then the bytes actually received, so a chunked
 * body without a length can't get past the cap.
 */
export async function readBodyText(req: Request, maxBytes: number, message = "Request is too large."): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError("too_large", message);
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError("too_large", message);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Parse JSON text and validate it with a (strict) zod schema. */
export function parseJson<S extends z.ZodType>(text: string, schema: S): z.infer<S> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError("bad_request", "Body must be JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError("bad_request", "Invalid request body.");
  return parsed.data;
}

/** Read and validate a JSON body, capped at `maxBytes`. */
export async function readJson<S extends z.ZodType>(
  req: Request,
  schema: S,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<z.infer<S>> {
  return parseJson(await readBodyText(req, maxBytes), schema);
}
