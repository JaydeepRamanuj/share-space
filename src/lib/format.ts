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
