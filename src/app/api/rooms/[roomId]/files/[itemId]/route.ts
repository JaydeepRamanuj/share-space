import { getBlobStore } from "@/lib/server/blob-store";
import { fileDownloadUrl } from "@/lib/server/files";
import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";

export const GET = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]/files/[itemId]">) => {
  const { roomId, itemId } = await ctx.params;
  return json(await fileDownloadUrl(getRoomStore(), getBlobStore(), req, roomId, itemId));
});
