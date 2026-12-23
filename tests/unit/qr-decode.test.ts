import { describe, expect, it } from "vitest";
import { cameraErrorKind } from "@/lib/qr-decode";

const err = (name: string) => new DOMException("x", name);

describe("cameraErrorKind", () => {
  it("maps getUserMedia failures to what the user is told", () => {
    expect(cameraErrorKind(err("NotAllowedError"))).toBe("denied");
    expect(cameraErrorKind(err("SecurityError"))).toBe("denied");
    expect(cameraErrorKind(err("NotFoundError"))).toBe("not_found");
    expect(cameraErrorKind(err("OverconstrainedError"))).toBe("not_found");
    expect(cameraErrorKind(new TypeError("no"))).toBe("unsupported");
    expect(cameraErrorKind(err("NotReadableError"))).toBe("failed");
    expect(cameraErrorKind("weird")).toBe("failed");
  });
});
