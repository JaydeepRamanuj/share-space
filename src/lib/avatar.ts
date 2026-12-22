/**
 * Avatars (D-048): generated initials with a colour, or an emoji. No images. The avatar
 * travels only inside the encrypted item meta, at most 64 bytes of JSON.
 */
import { z } from "@/lib/zod";
import { initials } from "./format";
import { LIMITS } from "./limits";

export const AVATAR_COLORS = ["amber", "pink", "sky", "violet", "lime", "orange", "teal", "slate"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

/** Tailwind classes per colour (light background, dark text). */
export const AVATAR_COLOR_CLASSES: Record<AvatarColor, string> = {
  amber: "bg-amber-100 text-amber-800",
  pink: "bg-pink-100 text-pink-800",
  sky: "bg-sky-100 text-sky-800",
  violet: "bg-violet-100 text-violet-800",
  lime: "bg-lime-100 text-lime-800",
  orange: "bg-orange-100 text-orange-800",
  teal: "bg-teal-100 text-teal-800",
  slate: "bg-slate-200 text-slate-800",
};

/** Emoji offered in the picker. Any short emoji is accepted from other devices. */
export const AVATAR_EMOJI = ["🦊", "🐼", "🐙", "🦉", "🐝", "🌵", "🍉", "🚀", "🎧", "⚡", "🌙", "🍀"] as const;

/** One or two letters or digits, or "?" for a name without any. */
const INITIALS_RE = /^(?:[\p{L}\p{N}]{1,2}|\?)$/u;

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

export const avatarSchema = z
  .object({
    kind: z.enum(["initials", "emoji"]),
    value: z.string().min(1).max(16),
    color: z.enum(AVATAR_COLORS),
  })
  .strict()
  .refine((a) => utf8Bytes(JSON.stringify(a)) <= LIMITS.maxAvatarBytes, "Avatar is too large")
  // Initials are letters or digits only; an emoji value must hold no letters or digits.
  .refine((a) => (a.kind === "initials" ? INITIALS_RE.test(a.value) : !/[\p{L}\p{N}]/u.test(a.value)), {
    message: "Invalid avatar",
  });
export type Avatar = z.infer<typeof avatarSchema>;

/** Same colour for the same name on every device. */
export function colorForName(name: string): AvatarColor {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** An initials avatar for a name. */
export function initialsAvatar(name: string, color: AvatarColor = colorForName(name)): Avatar {
  const value = initials(name);
  return { kind: "initials", value: INITIALS_RE.test(value) ? value : "?", color };
}

/**
 * The avatar to put in item meta, or undefined when it doesn't validate. Initials follow
 * the nickname used in the room, so they always match the name shown.
 */
export function avatarForMeta(avatar: Avatar | null, nickname: string): Avatar | undefined {
  if (!avatar) return undefined;
  const a = avatar.kind === "initials" ? initialsAvatar(nickname, avatar.color) : avatar;
  const parsed = avatarSchema.safeParse(a);
  return parsed.success ? parsed.data : undefined;
}
