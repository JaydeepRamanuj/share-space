import "server-only";
import { LIMITS, RATE_LIMITS, ROOM_KEY_GRACE_MS } from "@/lib/limits";
import {
  checkItemSizes,
  MAX_POST_ITEM_REQUEST_BYTES,
  postItemBodySchema,
  sinceSchema,
  type ListItemsResponse,
  type PostItemBody,
} from "@/lib/validation";
import { HttpError } from "./http";
import { enforceRateLimit } from "./ratelimit";
import type { AppendResult, RoomStore } from "./room-store";
import { loadAuthorizedRoom } from "./rooms";

/** GET /api/rooms/:id/items?since=n */
export async function listRoomItems(store: RoomStore, req: Request, roomId: string): Promise<ListItemsResponse> {
  await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "feed-read", RATE_LIMITS.feedRead, roomId);
  const raw = new URL(req.url).searchParams.get("since") ?? "0";
  const since = sinceSchema.safeParse(raw);
  if (!since.success) throw new HttpError("bad_request", "Invalid since parameter.");
  const items = await store.listItems(roomId, since.data, LIMITS.feedPageSize);
  return { items, next: since.data + items.length };
}

/**
 * Read a POST item body with a size cap, so a huge request is refused (413)
 * before it is parsed.
 */
async function readItemBody(req: Request): Promise<PostItemBody> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_POST_ITEM_REQUEST_BYTES) {
    throw new HttpError("too_large", "This message is too long. Send long text as a file.");
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_POST_ITEM_REQUEST_BYTES) {
    throw new HttpError("too_large", "This message is too long. Send long text as a file.");
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError("bad_request", "Body must be JSON.");
  }
  const parsed = postItemBodySchema.safeParse(data);
  if (!parsed.success) throw new HttpError("bad_request", "Invalid request body.");
  const tooLarge = checkItemSizes(parsed.data);
  if (tooLarge) throw new HttpError("too_large", tooLarge);
  return parsed.data;
}

/** POST /api/rooms/:id/items. Order: room live → token → rate limit → body → append. */
export async function postRoomItem(store: RoomStore, req: Request, roomId: string): Promise<AppendResult> {
  const room = await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "item-post", RATE_LIMITS.itemPost, roomId);
  const body = await readItemBody(req);
  return store.appendItem(
    roomId,
    { id: body.id, createdAt: Date.now(), kind: "text", meta: body.meta, body: body.body },
    room.expiresAt + ROOM_KEY_GRACE_MS,
  );
}
