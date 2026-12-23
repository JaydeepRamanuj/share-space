import { getBlobStore } from "@/lib/server/blob-store";
import { cleanupRoom } from "@/lib/server/cleanup";
import { errorResponse, handle, json, readBodyText } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { getScheduler } from "@/lib/server/scheduler";
import { cleanupPayloadSchema } from "@/lib/validation";

/**
 * Scheduler callback (docs/specs/06-cleanup.md). The signature is checked against the raw
 * body before anything is parsed; an invalid one gets 401 and nothing else happens.
 */
export const POST = handle(async (req: Request) => {
  // Cleanup messages are a few dozen bytes; refuse anything large before verifying.
  const raw = await readBodyText(req, 4 * 1024);
  const valid = await getScheduler().verifyCallback(req.headers.get("upstash-signature"), raw);
  if (!valid) return errorResponse("unauthorized", "Invalid signature.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const parsed = cleanupPayloadSchema.safeParse(body);
  // A signed but malformed message will never succeed: answer 200 so QStash stops retrying.
  if (!parsed.success) return json({ ok: false });
  const result = await cleanupRoom({ store: getRoomStore(), blobs: getBlobStore() }, parsed.data.roomId, "expired");
  return json({ ok: true, result });
});
