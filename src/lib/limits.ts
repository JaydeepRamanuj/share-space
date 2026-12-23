/**
 * Every numeric limit in one place (docs/specs/00-overview.md).
 * Shared by client and server; the server is the one that enforces them.
 */

export const KB = 1024;
export const MB = 1024 * 1024;

/** Encrypted values add a version byte, a 12-byte IV and a 16-byte tag (docs/specs/03-encryption.md). */
export const ENCRYPTION_OVERHEAD_BYTES = 29;

export const LIMITS = {
  /** Max stored (encrypted) file size. Plaintext may be 29 bytes less. */
  maxFileBytes: 10 * MB,
  maxFilesPerRoom: 20,
  maxRoomBytes: 50 * MB,
  /** Largest file a user can pick: the stored ciphertext adds 29 bytes. */
  maxFilePlaintextBytes: 10 * MB - ENCRYPTION_OVERHEAD_BYTES,
  /** D-005 (proposed). */
  maxTextPlaintextBytes: 500 * KB,
  /** Text files larger than this are download-only. */
  textPreviewCutoffBytes: 500 * KB,
  /** Text longer than this is shown without highlighting (no worker; D-029). */
  highlightMaxBytes: 50 * KB,
  maxMetaBytes: 4 * KB,
  /**
   * Max stored text body: base64 of the 500 KB plaintext plus AES-GCM overhead.
   */
  maxTextBodyBytes: Math.ceil((500 * KB + ENCRYPTION_OVERHEAD_BYTES) / 3) * 4,
  nicknameMinChars: 1,
  nicknameMaxChars: 32,
  feedPollMs: 3_000,
  feedPollOfflineMs: 10_000,
  feedPageSize: 100,
  /** Avatar in the encrypted item meta (D-048): kind, value and colour as JSON. */
  maxAvatarBytes: 64,
} as const;

/** Room durations (D-004, proposed). */
export const DURATION = {
  presets: [10, 30, 60] as const,
  defaultMinutes: 10,
  customMinMinutes: 5,
  /** Overridable with ROOM_MAX_MINUTES. */
  defaultMaxMinutes: 120,
  /** Only with DEV_ALLOW_SHORT_ROOMS=1. */
  devMinMinutes: 1,
  /** Highest value ROOM_MAX_MINUTES accepts: no room can outlive this. */
  maxMinutesCeiling: 24 * 60,
} as const;

/** Room countdown turns amber below this. */
export const EXPIRY_WARNING_MS = 2 * 60 * 1000;

/** A reserved room id must be used within this time. */
export const RESERVATION_TTL_MS = 60 * 1000;

/** An upload reservation counts against the quota for this long (docs/specs/04-files.md). */
export const UPLOAD_RESERVATION_TTL_MS = 10 * 60 * 1000;

/** Download URLs for stored files are valid this long. */
export const DOWNLOAD_URL_TTL_MS = 5 * 60 * 1000;

/** Redis keys outlive expiry by this much as a safety net (cleanup removes them earlier). */
export const ROOM_KEY_GRACE_MS = 2 * 60 * 60 * 1000;

/** Rate limits (docs/specs/09-security.md). `limit` is env-tunable where noted. */
export const RATE_LIMITS = {
  /** Reserve/create room: 5 per 10 min per IP. Env: RATE_LIMIT_ROOM_CREATE. */
  roomCreate: { limit: 5, windowMs: 10 * 60 * 1000 },
  /** Read room meta: 60 per min per IP per room. */
  roomRead: { limit: 60, windowMs: 60 * 1000 },
  /**
   * Read feed: 120 per min per IP per room (D-016). A phone and a computer on the same
   * Wi-Fi share an IP and each polls 20 times a minute.
   */
  feedRead: { limit: 120, windowMs: 60 * 1000 },
  /** Post text item: 30 per min per IP per room. */
  itemPost: { limit: 30, windowMs: 60 * 1000 },
  /**
   * Sign upload: 40 per 10 min per IP per room (D-023; spec 09 says 20, which equals the
   * file cap, so one retry or two devices on the same Wi-Fi could not fill a room).
   */
  signUpload: { limit: 40, windowMs: 10 * 60 * 1000 },
  /** Verify upload: counted like a post (30 per min per IP per room). */
  verifyUpload: { limit: 30, windowMs: 60 * 1000 },
  /** Owner delete: 10 per min per IP per room. */
  roomDelete: { limit: 10, windowMs: 60 * 1000 },
  /** Owner extends the room's time: 10 per 10 min per IP per room (spec 12, Phase 13). */
  roomExtend: { limit: 10, windowMs: 10 * 60 * 1000 },
  /** Download URL: 60 per min per IP per room. */
  download: { limit: 60, windowMs: 60 * 1000 },
  /** ICE config for direct transfer: 30 per min per IP (each PIN or connect attempt fetches it once). */
  ice: { limit: 30, windowMs: 60 * 1000 },
} as const;

export type DurationBounds = { min: number; max: number };

/** True when `minutes` is an allowed room duration for the given bounds. */
export function isAllowedDuration(minutes: number, bounds: DurationBounds): boolean {
  return Number.isInteger(minutes) && minutes >= bounds.min && minutes <= bounds.max;
}

/** Public limits returned by GET /api/rooms/:id. */
export function publicRoomLimits() {
  return {
    maxFileBytes: LIMITS.maxFileBytes,
    maxFilesPerRoom: LIMITS.maxFilesPerRoom,
    maxRoomBytes: LIMITS.maxRoomBytes,
    maxTextPlaintextBytes: LIMITS.maxTextPlaintextBytes,
  };
}
