import { describe, expect, it } from "vitest";
import { DURATION, isAllowedDuration, LIMITS, MB } from "@/lib/limits";

describe("limits", () => {
  it("match the spec", () => {
    expect(LIMITS.maxFileBytes).toBe(10 * MB);
    expect(LIMITS.maxFilesPerRoom).toBe(20);
    expect(LIMITS.maxRoomBytes).toBe(50 * MB);
    expect(DURATION.presets).toEqual([10, 30, 60]);
  });

  it("accepts integer durations inside the bounds only", () => {
    const bounds = { min: 5, max: 120 };
    expect(isAllowedDuration(5, bounds)).toBe(true);
    expect(isAllowedDuration(120, bounds)).toBe(true);
    expect(isAllowedDuration(4, bounds)).toBe(false);
    expect(isAllowedDuration(121, bounds)).toBe(false);
    expect(isAllowedDuration(10.5, bounds)).toBe(false);
    expect(isAllowedDuration(Number.NaN, bounds)).toBe(false);
  });

  it("every preset is inside the default bounds", () => {
    for (const p of DURATION.presets) {
      expect(isAllowedDuration(p, { min: DURATION.customMinMinutes, max: DURATION.defaultMaxMinutes })).toBe(true);
    }
  });
});
