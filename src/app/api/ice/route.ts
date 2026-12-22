import { handle, json } from "@/lib/server/http";
import { getIceConfig } from "@/lib/server/ice";
import { getRoomStore } from "@/lib/server/room-store";

export const GET = handle(async (req: Request) => json(await getIceConfig(getRoomStore(), req)));
