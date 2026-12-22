import { handle, json, readJson } from "@/lib/server/http";
import { getRoomStore } from "@/lib/server/room-store";
import { createRoom } from "@/lib/server/rooms";
import { createRoomBodySchema } from "@/lib/validation";

export const POST = handle(async (req: Request) => {
  const body = await readJson(req, createRoomBodySchema);
  const result = await createRoom(getRoomStore(), body);
  return json(result, 201);
});
