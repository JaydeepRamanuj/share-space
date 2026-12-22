import { handle, json } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { reserveRoom } from "@/lib/server/rooms";

export const POST = handle(async (req: Request) => {
  const result = await reserveRoom(getRoomStore(), req);
  return json(result, 201);
});
