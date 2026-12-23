import { describe, expect, it } from "vitest";
import { createRoomBodySchema, nicknameSchema, parseRoomLink } from "@/lib/validation";
import { formatMinutesLeft, formatRelativeTime, formatRemaining, initials, shortRoomId } from "@/lib/format";

const ID = "AbCdEfGhIjKlMnOpQrSt_-";
const H = "a".repeat(43);

describe("createRoomBodySchema", () => {
  it("accepts a body with both hashes", () => {
    expect(createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: 10, accessHash: H, ownerHash: H }).success).toBe(
      true,
    );
  });
  it("requires both hashes", () => {
    expect(createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: 10 }).success).toBe(false);
    expect(createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: 10, accessHash: H }).success).toBe(false);
  });
  it("rejects unknown fields (strict)", () => {
    expect(
      createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: 10, accessHash: H, ownerHash: H, extra: 1 }).success,
    ).toBe(false);
  });
  it("rejects bad ids and durations", () => {
    expect(createRoomBodySchema.safeParse({ roomId: "short", durationMinutes: 10 }).success).toBe(false);
    expect(createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: "10" }).success).toBe(false);
    expect(createRoomBodySchema.safeParse({ roomId: ID, durationMinutes: 1.5 }).success).toBe(false);
  });
});

describe("parseRoomLink", () => {
  it("parses a full link", () => {
    expect(parseRoomLink(`https://share-space.app/room/${ID}#secret-key`)).toEqual({
      ok: true,
      roomId: ID,
      key: "secret-key",
    });
  });
  it("parses a bare path and trims whitespace", () => {
    expect(parseRoomLink(`  /room/${ID}#k  `)).toMatchObject({ ok: true, roomId: ID, key: "k" });
  });
  it("reports a missing key", () => {
    expect(parseRoomLink(`https://share-space.app/room/${ID}`)).toEqual({ ok: false, reason: "missing_key" });
    expect(parseRoomLink(`https://share-space.app/room/${ID}#`)).toEqual({ ok: false, reason: "missing_key" });
  });
  it("rejects other links", () => {
    expect(parseRoomLink("")).toEqual({ ok: false, reason: "invalid" });
    expect(parseRoomLink("https://example.com/#x")).toEqual({ ok: false, reason: "invalid" });
    expect(parseRoomLink("https://share-space.app/room/bad#x")).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("nicknameSchema", () => {
  it("trims and enforces 1 to 32 characters", () => {
    expect(nicknameSchema.parse("  Mia ")).toBe("Mia");
    expect(nicknameSchema.safeParse("   ").success).toBe(false);
    expect(nicknameSchema.safeParse("x".repeat(33)).success).toBe(false);
    expect(nicknameSchema.safeParse("x".repeat(32)).success).toBe(true);
  });
});

describe("format", () => {
  it("formats the countdown", () => {
    expect(formatRemaining(0)).toBe("00:00");
    expect(formatRemaining(1)).toBe("00:01");
    expect(formatRemaining(42 * 60_000 + 18_000)).toBe("42:18");
    expect(formatRemaining(65 * 60_000 + 9_000)).toBe("1:05:09");
  });
  it("formats minutes left and short ids", () => {
    expect(formatMinutesLeft(41 * 60_000 + 1)).toBe("42 min");
    expect(formatMinutesLeft(30_000)).toBe("1 min");
    expect(shortRoomId(ID)).toBe("AbCd…_-");
  });
});

describe("format helpers for the feed", () => {
  it("initials", () => {
    expect(initials("Aarav")).toBe("AA");
    expect(initials("Mia Lopez")).toBe("ML");
    expect(initials("  zoë  ")).toBe("ZO");
    expect(initials("😀x")).toBe("😀X");
    expect(initials("")).toBe("?");
  });
  it("relative time", () => {
    const now = 10_000_000;
    expect(formatRelativeTime(now - 5_000, now)).toBe("just now");
    expect(formatRelativeTime(now + 5_000, now)).toBe("just now");
    expect(formatRelativeTime(now - 12 * 60_000, now)).toBe("12 min ago");
    expect(formatRelativeTime(now - 12 * 60_000, now, "short")).toBe("12m");
    expect(formatRelativeTime(now - 2 * 3_600_000, now, "short")).toBe("2h");
  });
});
