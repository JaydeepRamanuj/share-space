import { handle, json } from "@/lib/server/http";
import { listRoomItems, postRoomItem } from "@/lib/server/items";
import { getRoomStore } from "@/lib/server/room-store";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]/items">) => {
  const { roomId } = await ctx.params;
  return json(await listRoomItems(getRoomStore(), req, roomId));
});

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]/items">) => {
  const { roomId } = await ctx.params;
  const { created, item } = await postRoomItem(getRoomStore(), req, roomId);
  return json({ item }, created ? 201 : 200);
});
