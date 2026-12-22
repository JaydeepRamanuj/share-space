import { getBlobStore } from "@/lib/server/blob-store";
import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { deleteRoomAsOwner, extendRoomAsOwner, getRoomMeta } from "@/lib/server/rooms";
import { getScheduler } from "@/lib/server/scheduler";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  return json(await getRoomMeta(getRoomStore(), req, roomId));
});

export const DELETE = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  await deleteRoomAsOwner({ store: getRoomStore(), blobs: getBlobStore() }, req, roomId);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});

/** Owner extends the room's time (docs/specs/12-v2-improvements.md, Phase 13). */
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  return json(await extendRoomAsOwner({ store: getRoomStore(), scheduler: getScheduler() }, req, roomId));
});
