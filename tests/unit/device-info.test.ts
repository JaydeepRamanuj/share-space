import { describe, expect, it } from "vitest";
import {
  classifyCandidate,
  describeDevice,
  describeNetwork,
  describePeer,
  isPrivateAddress,
  parseDevice,
  parseHello,
  peerNetworkOf,
} from "@/lib/direct/device-info";

const UA = {
  chromeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("parseDevice (UA string)", () => {
  it.each([
    [UA.chromeWin, 0, { os: "Windows", browser: "Chrome", deviceType: "desktop" }],
    [UA.edgeWin, 0, { os: "Windows", browser: "Edge", deviceType: "desktop" }],
    [UA.firefoxLinux, 0, { os: "Linux", browser: "Firefox", deviceType: "desktop" }],
    [UA.safariMac, 0, { os: "macOS", browser: "Safari", deviceType: "desktop" }],
    [UA.safariMac, 5, { os: "iPadOS", browser: "Safari", deviceType: "tablet" }],
    [UA.safariIphone, 5, { os: "iOS", browser: "Safari", deviceType: "phone" }],
    [UA.chromeIphone, 5, { os: "iOS", browser: "Chrome", deviceType: "phone" }],
    [UA.chromeAndroid, 5, { os: "Android", browser: "Chrome", deviceType: "phone" }],
    [UA.androidTablet, 5, { os: "Android", browser: "Chrome", deviceType: "tablet" }],
    [UA.samsung, 5, { os: "Android", browser: "Samsung Internet", deviceType: "phone" }],
    [UA.chromebook, 0, { os: "ChromeOS", browser: "Chrome", deviceType: "desktop" }],
    ["curl/8.0", 0, { os: "Unknown", browser: "Unknown", deviceType: "desktop" }],
  ])("%s (touch %i)", (userAgent, maxTouchPoints, expected) => {
    expect(parseDevice({ userAgent, maxTouchPoints })).toEqual(expected);
  });
});

describe("parseDevice (userAgentData)", () => {
  it("prefers userAgentData brands and platform", () => {
    const d = parseDevice({
      userAgent: UA.chromeWin, // reduced UA
      userAgentData: {
        brands: [{ brand: "Not=A?Brand" }, { brand: "Chromium" }, { brand: "Microsoft Edge" }],
        mobile: false,
        platform: "Windows",
      },
    });
    expect(d).toEqual({ os: "Windows", browser: "Edge", deviceType: "desktop" });
  });

  it("uses mobile for Android phone vs tablet and falls back to Chromium", () => {
    const data = { brands: [{ brand: "Chromium" }, { brand: "Not_A Brand" }], platform: "Android" };
    expect(parseDevice({ userAgent: UA.androidTablet, userAgentData: { ...data, mobile: true } })).toEqual({
      os: "Android",
      browser: "Chromium",
      deviceType: "phone",
    });
    expect(parseDevice({ userAgent: UA.chromeAndroid, userAgentData: { ...data, mobile: false } }).deviceType).toBe(
      "tablet",
    );
  });

  it("falls back to the UA string for an unknown platform or no brands", () => {
    expect(parseDevice({ userAgent: UA.chromebook, userAgentData: { brands: [], platform: "Fuchsia" } })).toEqual({
      os: "ChromeOS",
      browser: "Chrome",
      deviceType: "desktop",
    });
  });
});

describe("hello schema", () => {
  const ok = { t: "hello", device: { os: "Windows", browser: "Chrome", deviceType: "desktop" } };

  it("accepts a well-formed hello", () => {
    expect(parseHello(JSON.stringify(ok))).toEqual(ok.device);
  });

  it.each([
    ["extra top-level field", { ...ok, ip: "1.2.3.4" }],
    ["extra device field", { ...ok, device: { ...ok.device, model: "X" } }],
    ["unknown device type", { ...ok, device: { ...ok.device, deviceType: "watch" } }],
    ["too long", { ...ok, device: { ...ok.device, os: "W".repeat(33) } }],
    ["markup", { ...ok, device: { ...ok.device, browser: "<b>Chrome</b>" } }],
    ["empty", { ...ok, device: { ...ok.device, os: "" } }],
    ["missing", { t: "hello" }],
    ["wrong type", { ...ok, t: "approved" }],
  ])("rejects %s", (_, msg) => {
    expect(parseHello(JSON.stringify(msg))).toBeNull();
  });

  it("rejects non-JSON, binary and oversized input", () => {
    expect(parseHello("{nope")).toBeNull();
    expect(parseHello(new Uint8Array([1, 2]))).toBeNull();
    expect(parseHello(JSON.stringify(ok) + " ".repeat(600))).toBeNull();
  });
});

describe("IP classification", () => {
  it.each([
    ["10.1.2.3", true],
    ["172.16.0.1", true],
    ["172.31.255.255", true],
    ["172.32.0.1", false],
    ["192.168.1.4", true],
    ["127.0.0.1", true],
    ["169.254.10.1", true],
    ["100.64.0.1", true],
    ["203.0.113.7", false],
    ["8.8.8.8", false],
    ["::1", true],
    ["fd12:3456::1", true],
    ["fe80::1", true],
    ["::ffff:192.168.0.1", true],
    ["2001:db8::1", false],
  ])("%s private=%s", (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });

  it("classifies candidates", () => {
    expect(classifyCandidate({ address: "203.0.113.7", candidateType: "srflx" })).toEqual({
      kind: "public",
      address: "203.0.113.7",
    });
    expect(classifyCandidate({ address: "198.51.100.2", candidateType: "host" })).toEqual({
      kind: "public",
      address: "198.51.100.2",
    });
    expect(classifyCandidate({ address: "192.168.1.4", candidateType: "host" })).toEqual({
      kind: "local",
      address: "192.168.1.4",
    });
    expect(classifyCandidate({ address: "198.51.100.9", candidateType: "relay" })).toEqual({ kind: "relay" });
    expect(classifyCandidate({ address: "1f0e2a3b-aaaa-bbbb.local", candidateType: "host" })).toBeNull();
    expect(classifyCandidate({ address: "example.com", candidateType: "host" })).toBeNull();
    expect(classifyCandidate({ candidateType: "srflx" })).toBeNull();
  });

  it("describes networks", () => {
    expect(describeNetwork({ kind: "public", address: "203.0.113.7" })).toBe("203.0.113.7 (public)");
    expect(describeNetwork({ kind: "local", address: "192.168.1.4" })).toBe("192.168.1.4 (local network)");
    expect(describeNetwork({ kind: "relay" })).toBe("Via relay");
  });
});

describe("summary", () => {
  it("formats the approval line", () => {
    const device = { os: "Windows", browser: "Chrome", deviceType: "desktop" } as const;
    expect(describeDevice(device)).toBe("Chrome on Windows · Desktop");
    expect(describePeer({ device, network: { kind: "public", address: "203.0.113.7" } })).toBe(
      "Chrome on Windows · Desktop · 203.0.113.7 (public)",
    );
    expect(describePeer({ device: null, network: { kind: "relay" } })).toBe("Via relay");
    expect(describePeer({ device: null, network: null })).toBeNull();
    expect(describeDevice({ os: "Unknown", browser: "Unknown", deviceType: "phone" })).toBe("A browser · Phone");
  });
});

describe("peerNetworkOf", () => {
  const pc = (entries: object[]) =>
    ({
      getStats: async () => new Map(entries.map((e) => [(e as { id: string }).id, e])),
    }) as unknown as RTCPeerConnection;

  it("reads the remote candidate of the selected pair (transport.selectedCandidatePairId)", async () => {
    const stats = [
      { id: "T1", type: "transport", selectedCandidatePairId: "P2" },
      { id: "P1", type: "candidate-pair", remoteCandidateId: "R1", nominated: true, state: "succeeded" },
      { id: "P2", type: "candidate-pair", remoteCandidateId: "R2" },
      { id: "R1", type: "remote-candidate", address: "192.168.1.9", candidateType: "host" },
      { id: "R2", type: "remote-candidate", address: "203.0.113.7", candidateType: "srflx" },
    ];
    expect(await peerNetworkOf(pc(stats))).toEqual({ kind: "public", address: "203.0.113.7" });
  });

  it("falls back to a selected or nominated pair, and the older ip field", async () => {
    const stats = [
      { id: "P1", type: "candidate-pair", remoteCandidateId: "R1", nominated: true, state: "succeeded" },
      { id: "R1", type: "remote-candidate", ip: "10.0.0.5", candidateType: "host" },
    ];
    expect(await peerNetworkOf(pc(stats))).toEqual({ kind: "local", address: "10.0.0.5" });
  });

  it("returns null without stats, for mDNS names, or when getStats throws", async () => {
    expect(await peerNetworkOf(null)).toBeNull();
    expect(await peerNetworkOf(pc([]))).toBeNull();
    const mdns = [
      { id: "P1", type: "candidate-pair", remoteCandidateId: "R1", selected: true },
      { id: "R1", type: "remote-candidate", address: "abc.local", candidateType: "host" },
    ];
    expect(await peerNetworkOf(pc(mdns))).toBeNull();
    const broken = { getStats: async () => Promise.reject(new Error("closed")) } as unknown as RTCPeerConnection;
    expect(await peerNetworkOf(broken)).toBeNull();
  });
});
