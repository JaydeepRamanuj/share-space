import { readFile } from "node:fs/promises";
import { LIMITS } from "@/lib/limits";
import { getLocalBlobStore } from "@/lib/server/blob-store";
import { handle, HttpError, json } from "@/lib/server/http";

/**
 * Local blob driver endpoint (docs/specs/04-files.md, D-006): stands in for Cloudinary in
 * development and e2e. Refuses to run in production (getLocalBlobStore asserts it).
 * Accepts a little more than the limit so the server-side size check in verify can be tested.
 */
const MAX_LOCAL_UPLOAD_BYTES = LIMITS.maxFileBytes + 1024 * 1024;

type Ctx = RouteContext<"/api/dev/blob/[roomId]/[itemId]">;

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const blobs = getLocalBlobStore();
  const { roomId, itemId } = await ctx.params;
  if (Number(req.headers.get("content-length") ?? "0") > MAX_LOCAL_UPLOAD_BYTES + 64 * 1024) {
    throw new HttpError("too_large", "File too large.");
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError("bad_request", "Expected multipart form data.");
  }
  const token = form.get("token");
  if (typeof token !== "string" || !blobs.verifyToken("upload", roomId, itemId, token)) {
    throw new HttpError("unauthorized", "Invalid or expired upload token.");
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) throw new HttpError("bad_request", "Missing file.");
  if (file.size > MAX_LOCAL_UPLOAD_BYTES) throw new HttpError("too_large", "File too large.");
  const written = await blobs.write(roomId, itemId, new Uint8Array(await file.arrayBuffer()));
  if (!written) throw new HttpError("conflict", "This file was already uploaded.");
  return json({ bytes: file.size }, 201);
});

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const blobs = getLocalBlobStore();
  const { roomId, itemId } = await ctx.params;
  const token = new URL(req.url).searchParams.get("token");
  if (!blobs.verifyToken("download", roomId, itemId, token)) {
    throw new HttpError("unauthorized", "Invalid or expired download link.");
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(blobs.path(roomId, itemId));
  } catch {
    throw new HttpError("not_found", "This file does not exist.");
  }
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
  });
});
