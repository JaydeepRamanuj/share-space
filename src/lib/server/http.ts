import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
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

/** Read and validate a JSON body. */
export async function readJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError("bad_request", "Body must be JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError("bad_request", "Invalid request body.");
  return parsed.data;
}
