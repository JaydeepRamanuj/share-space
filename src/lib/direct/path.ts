import { isPrivateAddress, looksLikeIp, selectedPairOf } from "./device-info";

/**
 * Which way a direct connection runs (docs/specs/13-local-transfer.md §13.1). Used to label
 * the connection, to enforce "Same Wi-Fi only" and to lift the size limit on a local path.
 */

export const CONNECTION_PATHS = ["local", "internet", "relay"] as const;
export type ConnectionPath = (typeof CONNECTION_PATHS)[number];

type Candidate = { address?: string; ip?: string; candidateType?: string };

/** The first 4 groups of an IPv6 address, normalised, or null when it isn't one. */
function ipv6Prefix64(ip: string): string | null {
  if (!ip.includes(":") || ip.includes(".")) return null;
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (groups.length !== 8) return null;
  return groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":");
}

/** True when the other device offered a host candidate with a public address in its SDP. */
function offersPublicHost(sdp: string): boolean {
  for (const m of sdp.matchAll(/^a=candidate:\S+ \d+ \S+ \d+ (\S+) \d+ typ host/gm)) {
    if (looksLikeIp(m[1]) && !isPrivateAddress(m[1])) return true;
  }
  return false;
}

/** The path of one ICE candidate pair, or null when the browser doesn't tell enough. */
export function pathOfPair(local: Candidate | undefined, remote: Candidate, remoteSdp = ""): ConnectionPath | null {
  if (local?.candidateType === "relay" || remote.candidateType === "relay") return "relay";
  const address = (remote.address ?? remote.ip ?? "").trim();
  if (looksLikeIp(address)) {
    if (isPrivateAddress(address)) return "local";
    const theirs = ipv6Prefix64(address);
    return theirs !== null && theirs === ipv6Prefix64((local?.address ?? local?.ip ?? "").trim()) ? "local" : "internet";
  }
  // Browsers hide the address of a candidate that was an mDNS `.local` name. Such a name only
  // resolves on the same network, so a working connection to it is local.
  if (remote.candidateType === "host") return offersPublicHost(remoteSdp) ? null : "local";
  if (remote.candidateType === "srflx") return "internet";
  return null;
}

/** Both devices' views of one connection. Either side may be unsure where the other is sure. */
export function combinePaths(a: ConnectionPath | null, b: ConnectionPath | null): ConnectionPath | null {
  for (const p of ["relay", "local", "internet"] as const) if (a === p || b === p) return p;
  return null;
}

export async function connectionPathOf(pc: RTCPeerConnection | null | undefined): Promise<ConnectionPath | null> {
  if (!pc) return null;
  try {
    const pair = await selectedPairOf(pc);
    return pair ? pathOfPair(pair.local, pair.remote, pc.remoteDescription?.sdp) : null;
  } catch {
    return null;
  }
}

const POLL_MS = 1_000;

/**
 * Reports the path now, every second, and as soon as ICE switches to another pair. Calls back
 * on every check, not only on changes, so the caller can time how long it has been unknown.
 */
export function watchPath(
  pc: RTCPeerConnection | null | undefined,
  onPath: (path: ConnectionPath | null) => void,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const check = async () => {
    const path = await connectionPathOf(pc);
    if (!stopped) onPath(path);
  };
  const loop = async () => {
    await check();
    if (!stopped) timer = setTimeout(() => void loop(), POLL_MS);
  };
  void loop();
  const ice = pc?.sctp?.transport?.iceTransport;
  const onSwitch = () => void check();
  ice?.addEventListener?.("selectedcandidatepairchange", onSwitch);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    ice?.removeEventListener?.("selectedcandidatepairchange", onSwitch);
  };
}

const LABEL: Record<ConnectionPath, string> = {
  local: "On your local network",
  internet: "Over the internet",
  relay: "Via relay",
};

export function describePath(path: ConnectionPath): string {
  return LABEL[path];
}
