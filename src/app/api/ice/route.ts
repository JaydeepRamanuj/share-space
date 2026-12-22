import { handle, json } from "@/lib/server/http";
import { getIceConfig } from "@/lib/server/ice";
import { getRoomStore } from "@/lib/server/room-store";

// Reading the request (rate limit) makes this GET request-time; `handle` rethrows the
// prerender bail-out so the build skips it instead of caching an error.
export const GET = handle(async (req: Request) => json(await getIceConfig(getRoomStore, req)));
