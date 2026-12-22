import { getBlobStore } from "@/lib/server/blob-store";
import { verifyUpload } from "@/lib/server/files";
import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]/uploads/verify">) => {
  const { roomId } = await ctx.params;
  const { created, item } = await verifyUpload(getRoomStore(), getBlobStore(), req, roomId);
  return json({ item }, created ? 201 : 200);
});
