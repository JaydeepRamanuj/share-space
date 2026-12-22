import { getBlobStore } from "@/lib/server/blob-store";
import { signUpload } from "@/lib/server/files";
import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[roomId]/uploads">) => {
  const { roomId } = await ctx.params;
  return json(await signUpload(getRoomStore(), getBlobStore(), req, roomId), 201);
});
