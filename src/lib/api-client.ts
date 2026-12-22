import type { z } from "zod";
import type { Item, ListItemsResponse, PostItemBody } from "./validation";
import {
  createRoomResponseSchema,
  errorResponseSchema,
  listItemsResponseSchema,
  postItemResponseSchema,
  reserveRoomResponseSchema,
  ROOM_TOKEN_HEADER,
  roomMetaSchema,
  type ErrorCode,
  type RoomMeta,
} from "./validation";

/** API error with the server's code. `status` 0 means the request never reached the server. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "network",
    message: string,
    /** From Retry-After on 429, in ms. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

async function request<S extends z.ZodType>(path: string, init: RequestInit, schema: S): Promise<z.infer<S>> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new ApiError(0, "network", "You seem to be offline. Check your connection and try again.");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorResponseSchema.safeParse(data);
    const retryAfter = Number(res.headers.get("retry-after"));
    const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined;
    if (parsed.success) {
      throw new ApiError(res.status, parsed.data.error.code, parsed.data.error.message, retryAfterMs);
    }
    throw new ApiError(res.status, "internal", "Something went wrong. Try again.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(res.status, "internal", "Unexpected response from the server.");
  return parsed.data;
}

export function reserveRoom() {
  return request("/api/rooms/reserve", { method: "POST" }, reserveRoomResponseSchema);
}

export function createRoom(body: { roomId: string; durationMinutes: number; accessHash: string; ownerHash: string }) {
  return request("/api/rooms", { method: "POST", body: JSON.stringify(body) }, createRoomResponseSchema);
}

/** Room routes need the access token T (never the room key). */
export type RoomAuth = { roomId: string; accessToken: string };

const authHeaders = (auth: RoomAuth) => ({ [ROOM_TOKEN_HEADER]: auth.accessToken });
const roomPath = (auth: RoomAuth) => `/api/rooms/${encodeURIComponent(auth.roomId)}`;

export function getRoom(auth: RoomAuth): Promise<RoomMeta> {
  return request(roomPath(auth), { method: "GET", headers: authHeaders(auth) }, roomMetaSchema);
}

export function listItems(auth: RoomAuth, since: number): Promise<ListItemsResponse> {
  return request(
    `${roomPath(auth)}/items?since=${since}`,
    { method: "GET", headers: authHeaders(auth) },
    listItemsResponseSchema,
  );
}

export async function postItem(auth: RoomAuth, body: PostItemBody): Promise<Item> {
  const res = await request(
    `${roomPath(auth)}/items`,
    { method: "POST", headers: authHeaders(auth), body: JSON.stringify(body) },
    postItemResponseSchema,
  );
  return res.item;
}
