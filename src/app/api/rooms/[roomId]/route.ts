import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { getRoomMeta } from "@/lib/server/rooms";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]">) => {
  const { roomId } = await ctx.params;
  return json(await getRoomMeta(getRoomStore(), req, roomId));
});
