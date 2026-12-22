import { describe, expect, it } from "vitest";
import { encryptionUnavailable } from "@/lib/secure-context";

describe("encryptionUnavailable", () => {
  it("is false in a secure context with crypto.subtle", () => {
    expect(encryptionUnavailable({ isSecureContext: true, crypto: { subtle: {} } })).toBe(false);
  });
  it("is true over plain http on a LAN address (not a secure context)", () => {
    expect(encryptionUnavailable({ isSecureContext: false, crypto: {} })).toBe(true);
  });
  it("is true when crypto.subtle is missing", () => {
    expect(encryptionUnavailable({ isSecureContext: true, crypto: {} })).toBe(true);
    expect(encryptionUnavailable({})).toBe(true);
  });
});
