import { describe, expect, it } from "vitest";
import { assertLocalDriverAllowed, getDurationBounds, parseEnv } from "@/lib/env";

describe("env", () => {
  it("defaults to local drivers", () => {
    const env = parseEnv({});
    expect(env.STORAGE_DRIVER).toBe("memory");
    expect(env.BLOB_DRIVER).toBe("local");
    expect(env.SCHEDULER_DRIVER).toBe("local");
  });

  it("requires Upstash credentials for the upstash driver, without echoing values", () => {
    expect(() => parseEnv({ STORAGE_DRIVER: "upstash", UPSTASH_REDIS_REST_TOKEN: "secret-value" })).toThrow(
      /UPSTASH_REDIS_REST_URL/,
    );
    try {
      parseEnv({ STORAGE_DRIVER: "upstash", UPSTASH_REDIS_REST_TOKEN: "secret-value" });
    } catch (e) {
      expect(String(e)).not.toContain("secret-value");
    }
  });

  it("refuses local drivers in production", () => {
    const env = parseEnv({ NODE_ENV: "production" });
    expect(() => assertLocalDriverAllowed(env, "STORAGE_DRIVER=memory")).toThrow(/cannot run in production/);
  });

  it("allows local drivers for e2e in production mode, but never on Vercel", () => {
    expect(() =>
      assertLocalDriverAllowed(parseEnv({ NODE_ENV: "production", E2E_LOCAL_DRIVERS: "1" }), "x"),
    ).not.toThrow();
    expect(() =>
      assertLocalDriverAllowed(parseEnv({ NODE_ENV: "production", E2E_LOCAL_DRIVERS: "1", VERCEL: "1" }), "x"),
    ).toThrow();
  });

  it("computes duration bounds", () => {
    expect(getDurationBounds(parseEnv({}))).toEqual({ min: 5, max: 120 });
    expect(getDurationBounds(parseEnv({ ROOM_MAX_MINUTES: "60" }))).toEqual({ min: 5, max: 60 });
    expect(getDurationBounds(parseEnv({ DEV_ALLOW_SHORT_ROOMS: "1" }))).toEqual({ min: 1, max: 120 });
    expect(getDurationBounds(parseEnv({ DEV_ALLOW_SHORT_ROOMS: "1", VERCEL_ENV: "production" }))).toEqual({
      min: 5,
      max: 120,
    });
  });
});
