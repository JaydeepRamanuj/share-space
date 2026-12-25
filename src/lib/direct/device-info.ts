import { z } from "@/lib/zod";

/**
 * "Who is connecting" details for direct transfer (docs/specs/12-v2-improvements.md §Phase 14,
 * D-044, D-054). The guest describes its own device in a `hello` message; the host reads the
 * peer's network address from WebRTC stats. Nothing here leaves the two devices, and there
 * is no location and no third-party lookup.
 */

export const DEVICE_TYPES = ["desktop", "phone", "tablet"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

/** Names are short labels like "Chrome" or "Windows"; anything else is refused. */
const label = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[\p{L}\p{N} .()-]+$/u);

export const deviceInfoSchema = z
  .object({
    os: label,
    browser: label,
    deviceType: z.enum(DEVICE_TYPES),
  })
  .strict();

export type DeviceInfo = z.infer<typeof deviceInfoSchema>;

export const helloSchema = z.object({ t: z.literal("hello"), device: deviceInfoSchema }).strict();
export type Hello = z.infer<typeof helloSchema>;

/** Parse a `hello` string from the guest. Anything malformed returns null and is ignored. */
export function parseHello(raw: unknown): DeviceInfo | null {
  if (typeof raw !== "string" || raw.length > 512) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const res = helloSchema.safeParse(data);
  return res.success ? res.data.device : null;
}

export const UNKNOWN = "Unknown";

// ---- parsing the browser's own description ----

/** The parts of `navigator.userAgentData` (low entropy only) that we read. */
export type UaData = {
  brands?: readonly { brand: string; version?: string }[];
  mobile?: boolean;
  platform?: string;
};

export type UaInput = {
  userAgent: string;
  userAgentData?: UaData | null;
  /** iPadOS reports a Mac user agent; touch points tell them apart. */
  maxTouchPoints?: number;
};

const BRAND_NAMES: [RegExp, string][] = [
  [/^Microsoft Edge$/i, "Edge"],
  [/^Opera$/i, "Opera"],
  [/^Brave$/i, "Brave"],
  [/^Vivaldi$/i, "Vivaldi"],
  [/^Samsung Internet$/i, "Samsung Internet"],
  [/^YaBrowser$/i, "Yandex"],
  [/^Google Chrome$/i, "Chrome"],
];

const PLATFORM_NAMES: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  android: "Android",
  "chrome os": "ChromeOS",
  chromeos: "ChromeOS",
  "chromium os": "ChromeOS",
  linux: "Linux",
  ios: "iOS",
};

function browserFromBrands(brands: readonly { brand: string }[]): string | null {
  for (const [re, name] of BRAND_NAMES) if (brands.some((b) => re.test(b.brand))) return name;
  if (brands.some((b) => /^Chromium$/i.test(b.brand))) return "Chromium";
  return null;
}

function osFromUa(ua: string, touch: number): string {
  if (/iPhone|iPod/.test(ua)) return "iOS";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "iPadOS";
  if (/Android/.test(ua)) return "Android";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Linux|X11/.test(ua)) return "Linux";
  return UNKNOWN;
}

function browserFromUa(ua: string): string {
  if (/EdgiOS\/|EdgA\/|Edg\//.test(ua)) return "Edge";
  if (/OPR\/|OPiOS\//.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/YaBrowser\//.test(ua)) return "Yandex";
  if (/Vivaldi\//.test(ua)) return "Vivaldi";
  if (/Firefox\/|FxiOS\//.test(ua)) return "Firefox";
  if (/CriOS\//.test(ua)) return "Chrome";
  if (/Chrome\//.test(ua)) return "Chrome";
  if (/Version\/[\d.]+.*Safari\//.test(ua)) return "Safari";
  return UNKNOWN;
}

function deviceTypeFor(os: string, ua: string, mobile: boolean | undefined): DeviceType {
  if (os === "iPadOS") return "tablet";
  if (os === "iOS") return "phone";
  if (os === "Android") {
    if (mobile !== undefined) return mobile ? "phone" : "tablet";
    return /Mobile/.test(ua) ? "phone" : "tablet";
  }
  if (mobile) return "phone";
  return "desktop";
}

/** `{ os, browser, deviceType }` for this browser: userAgentData when present, else the UA string. */
export function parseDevice({ userAgent, userAgentData, maxTouchPoints = 0 }: UaInput): DeviceInfo {
  const ua = userAgent.slice(0, 1024);
  const uaOs = osFromUa(ua, maxTouchPoints);
  const platform = userAgentData?.platform ? PLATFORM_NAMES[userAgentData.platform.toLowerCase()] : undefined;
  // A Mac platform with touch is an iPad in desktop mode.
  const os = platform === "macOS" && uaOs === "iPadOS" ? "iPadOS" : (platform ?? uaOs);
  const browser = (userAgentData?.brands && browserFromBrands(userAgentData.brands)) || browserFromUa(ua);
  const info = { os, browser, deviceType: deviceTypeFor(os, ua, userAgentData?.mobile) };
  // Always matches the schema (names above are fixed); the parse keeps it honest.
  const res = deviceInfoSchema.safeParse(info);
  return res.success ? res.data : { os: UNKNOWN, browser: UNKNOWN, deviceType: "desktop" };
}

/** This browser's device info (client only). */
export function currentDevice(): DeviceInfo {
  const nav = navigator as Navigator & { userAgentData?: UaData };
  return parseDevice({
    userAgent: nav.userAgent,
    userAgentData: nav.userAgentData ?? null,
    maxTouchPoints: nav.maxTouchPoints,
  });
}

const TYPE_LABEL: Record<DeviceType, string> = { desktop: "Desktop", phone: "Phone", tablet: "Tablet" };

/** "Chrome on Windows · Desktop" */
export function describeDevice(d: DeviceInfo): string {
  const browser = d.browser === UNKNOWN ? "A browser" : d.browser;
  const os = d.os === UNKNOWN ? "" : ` on ${d.os}`;
  return `${browser}${os} · ${TYPE_LABEL[d.deviceType]}`;
}

// ---- the peer's network address ----

export type NetworkKind = "public" | "local" | "relay";
export type PeerNetwork = { kind: NetworkKind; address?: string };

function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** Private, loopback, link-local and carrier-grade NAT ranges count as "local network". */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ipv4Parts(ip);
  if (v4) {
    const [a, b] = v4;
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v6 = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (v6 === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return isPrivateAddress(mapped[1]);
  return /^f[cd][0-9a-f]{2}:/.test(v6) || /^fe[89ab][0-9a-f]:/.test(v6);
}

export function looksLikeIp(s: string): boolean {
  return ipv4Parts(s) !== null || (/^[0-9a-fA-F:.]+$/.test(s) && s.includes(":") && s.length <= 45);
}

/**
 * Classify the remote candidate of the selected pair. TURN → "relay" with no address (the
 * address would be the relay's, not the device's). mDNS `.local` names and anything that is
 * not an IP address → null (nothing shown).
 */
export function classifyCandidate(c: { address?: string; candidateType?: string }): PeerNetwork | null {
  if (c.candidateType === "relay") return { kind: "relay" };
  const address = c.address?.trim();
  if (!address || address.endsWith(".local") || !looksLikeIp(address)) return null;
  return { kind: isPrivateAddress(address) ? "local" : "public", address };
}

type StatLike = {
  id: string;
  type: string;
  selectedCandidatePairId?: string;
  selected?: boolean;
  nominated?: boolean;
  state?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  address?: string;
  ip?: string;
  candidateType?: string;
};

/** Both candidates of the ICE pair in use, from `getStats()`. */
export async function selectedPairOf(
  pc: RTCPeerConnection,
): Promise<{ local: StatLike | undefined; remote: StatLike } | null> {
  const report = await pc.getStats();
  const stats = new Map<string, StatLike>();
  report.forEach((s: StatLike) => stats.set(s.id, s));
  let pair: StatLike | undefined;
  for (const s of stats.values()) {
    if (s.type === "transport" && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId);
  }
  // Firefox marks the pair itself; otherwise take a nominated, working pair.
  pair ??= [...stats.values()].find((s) => s.type === "candidate-pair" && s.selected);
  pair ??= [...stats.values()].find((s) => s.type === "candidate-pair" && s.nominated && s.state === "succeeded");
  const remote = pair?.remoteCandidateId ? stats.get(pair.remoteCandidateId) : undefined;
  if (!remote) return null;
  return { local: pair?.localCandidateId ? stats.get(pair.localCandidateId) : undefined, remote };
}

/** The peer's network from `getStats()`: the remote candidate of the selected ICE pair. */
export async function peerNetworkOf(pc: RTCPeerConnection | null | undefined): Promise<PeerNetwork | null> {
  if (!pc) return null;
  try {
    const remote = (await selectedPairOf(pc))?.remote;
    if (!remote) return null;
    return classifyCandidate({ address: remote.address ?? remote.ip, candidateType: remote.candidateType });
  } catch {
    return null;
  }
}

const NETWORK_LABEL: Record<NetworkKind, string> = { public: "public", local: "local network", relay: "via relay" };

/** "203.0.113.7 (public)", "192.168.1.4 (local network)" or "Via relay". */
export function describeNetwork(n: PeerNetwork): string {
  if (n.kind === "relay" || !n.address) return "Via relay";
  return `${n.address} (${NETWORK_LABEL[n.kind]})`;
}

/** "Chrome on Windows · Desktop · 203.0.113.7 (public)", or null while nothing is known. */
export function describePeer(peer: { device: DeviceInfo | null; network: PeerNetwork | null }): string | null {
  const parts = [peer.device ? describeDevice(peer.device) : "", peer.network ? describeNetwork(peer.network) : ""];
  return parts.filter(Boolean).join(" · ") || null;
}
