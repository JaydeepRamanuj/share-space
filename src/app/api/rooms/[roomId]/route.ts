import { getBlobStore } from "@/lib/server/blob-store";
import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { deleteRoomAsOwner, getRoomMeta } from "@/lib/server/rooms";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  return json(await getRoomMeta(getRoomStore(), req, roomId));
});

export const DELETE = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  await deleteRoomAsOwner({ store: getRoomStore(), blobs: getBlobStore() }, req, roomId);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
