import { decodeRoomKey, deriveAccessToken, generateOwnerToken, generateRoomKey, hashToken } from "@/lib/crypto";

/** Client-side room secrets for tests, as the create page makes them. */
export async function roomSecrets(roomId: string) {
  const key = generateRoomKey();
  const ownerToken = generateOwnerToken();
  const accessToken = await deriveAccessToken(decodeRoomKey(key), roomId);
  return {
    key,
    accessToken,
    ownerToken,
    accessHash: await hashToken(accessToken),
    ownerHash: await hashToken(ownerToken),
  };
}

/** Access tokens of rooms created in a test file, by room id. */
export const tokens = new Map<string, string>();
