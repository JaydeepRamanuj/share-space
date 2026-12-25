/** "42:18" under an hour, "1:05:09" from an hour. Rounds up so 0:00 means expired. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${String(m).padStart(2, "0")}:${ss}`;
}

/** "42 min left" style, rounded up, for short labels. */
export function formatMinutesLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  if (minutes >= 120 && minutes % 60 === 0) return `${minutes / 60} hours`;
  return minutes === 1 ? "1 min" : `${minutes} min`;
}

/** "k7Qp…x2" */
export function shortRoomId(roomId: string): string {
  return roomId.length > 8 ? `${roomId.slice(0, 4)}…${roomId.slice(-2)}` : roomId;
}

export function formatMB(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? String(mb) : mb.toFixed(1);
}

/** "AR" for "Aarav Rao", "MI" for "Mia". Uppercase, at most 2 characters. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const chars = (w: string) => Array.from(w);
  const out = words.length > 1 ? chars(words[0])[0] + chars(words[1])[0] : chars(words[0]).slice(0, 2).join("");
  return out.toUpperCase();
}

/**
 * Relative time: "just now", "12 min ago", "3 h ago" (long) or "now", "12m", "3h" (short).
 */
export function formatRelativeTime(thenMs: number, nowMs: number, style: "long" | "short" = "long"): string {
  const s = Math.max(0, Math.floor((nowMs - thenMs) / 1000));
  if (s < 60) return style === "long" ? "just now" : "now";
  const m = Math.floor(s / 60);
  if (m < 60) return style === "long" ? `${m} min ago` : `${m}m`;
  const h = Math.floor(m / 60);
  return style === "long" ? `${h} h ago` : `${h}h`;
}

/** "512 B", "3.4 KB", "8.1 MB", "2.4 GB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** Short uppercase extension for the file tile: "PDF", "JPG", "FILE". */
export function fileBadge(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  return m ? m[1].slice(0, 4).toUpperCase() : "FILE";
}
