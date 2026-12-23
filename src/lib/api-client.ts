import type { z } from "@/lib/zod";
import type { Item, ListItemsResponse, PostItemBody, SignUploadResponse, UploadTarget, VerifyUploadBody } from "./validation";
import {
  createRoomResponseSchema,
  errorResponseSchema,
  extendRoomResponseSchema,
  fileUrlResponseSchema,
  signUploadResponseSchema,
  listItemsResponseSchema,
  postItemResponseSchema,
  reserveRoomResponseSchema,
  OWNER_TOKEN_HEADER,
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

/** Owner delete: `DELETE /api/rooms/:id` with the owner token O (204, no body). */
export async function deleteRoom(roomId: string, ownerToken: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: "DELETE",
      headers: { [OWNER_TOKEN_HEADER]: ownerToken },
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new ApiError(0, "network", "You seem to be offline. Check your connection and try again.");
  }
  if (res.status === 204) return;
  const parsed = errorResponseSchema.safeParse(await res.json().catch(() => null));
  if (parsed.success) throw new ApiError(res.status, parsed.data.error.code, parsed.data.error.message);
  throw new ApiError(res.status, "internal", "Couldn't delete the room. Try again.");
}

/** Owner extends the room: `PATCH /api/rooms/:id` with the owner token O. */
export function extendRoom(roomId: string, ownerToken: string, addMinutes: number) {
  return request(
    `/api/rooms/${encodeURIComponent(roomId)}`,
    { method: "PATCH", headers: { [OWNER_TOKEN_HEADER]: ownerToken }, body: JSON.stringify({ addMinutes }) },
    extendRoomResponseSchema,
  );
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

/** Reserve quota and get signed upload parameters. `size` is the ciphertext size. */
export function signUpload(auth: RoomAuth, body: { itemId: string; size: number }): Promise<SignUploadResponse> {
  return request(
    `${roomPath(auth)}/uploads`,
    { method: "POST", headers: authHeaders(auth), body: JSON.stringify(body) },
    signUploadResponseSchema,
  );
}

export async function verifyUpload(auth: RoomAuth, body: VerifyUploadBody): Promise<Item> {
  const res = await request(
    `${roomPath(auth)}/uploads/verify`,
    { method: "POST", headers: authHeaders(auth), body: JSON.stringify(body) },
    postItemResponseSchema,
  );
  return res.item;
}

export function getFileUrl(auth: RoomAuth, itemId: string) {
  return request(
    `${roomPath(auth)}/files/${encodeURIComponent(itemId)}`,
    { method: "GET", headers: authHeaders(auth) },
    fileUrlResponseSchema,
  );
}

/**
 * Send ciphertext straight to blob storage (Cloudinary in production, the local dev route
 * otherwise) as multipart `fields` + `file`, with progress from 0 to 1. Never sends the
 * room token: the upload is authorised by the signed fields alone.
 */
export function uploadBlob(
  target: UploadTarget,
  data: Uint8Array<ArrayBuffer>,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
    form.append("file", new Blob([data], { type: "application/octet-stream" }), "blob");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", target.url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new ApiError(xhr.status, "internal", "The upload failed. Try again."));
      }
    };
    xhr.onerror = () =>
      reject(new ApiError(0, "network", "You seem to be offline. Check your connection and try again."));
    xhr.onabort = () => reject(new ApiError(0, "network", "Upload cancelled."));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/** Fetch a stored file's ciphertext from its short-lived URL. */
export async function fetchBlob(url: string): Promise<Uint8Array<ArrayBuffer>> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    throw new ApiError(0, "network", "You seem to be offline. Check your connection and try again.");
  }
  if (!res.ok) throw new ApiError(res.status, "internal", "Couldn't download this file. Try again.");
  return new Uint8Array(await res.arrayBuffer());
}
