import { AVATAR_COLOR_CLASSES, colorForName, type Avatar } from "@/lib/avatar";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A person's avatar: their chosen initials colour or emoji (from encrypted item meta), or
 * initials in a colour picked from the name. `mine` without a chosen avatar shows "YO" in
 * the brand colour, as before.
 */
export function UserAvatar({
  name,
  avatar,
  mine = false,
  className,
}: {
  name: string;
  avatar?: Avatar | null;
  mine?: boolean;
  className?: string;
}) {
  const base = "flex shrink-0 items-center justify-center rounded-full font-semibold select-none";
  if (avatar) {
    return (
      <span aria-hidden className={cn(base, AVATAR_COLOR_CLASSES[avatar.color], className)}>
        {avatar.kind === "emoji" ? <span className="text-[1.25em] leading-none">{avatar.value}</span> : avatar.value}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(base, mine ? "bg-brand-bg text-brand" : AVATAR_COLOR_CLASSES[colorForName(name)], className)}
    >
      {initials(mine ? "You" : name)}
    </span>
  );
}
