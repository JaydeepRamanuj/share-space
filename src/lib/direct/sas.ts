/**
 * Security code (SAS) for direct transfer (docs/specs/07-direct-transfer.md, D-003, D-007).
 * Both devices hash the two DTLS certificate fingerprints from the SDP. A relay in the
 * middle would have to terminate DTLS itself, so its fingerprints, and the code, would differ.
 */

export const SAS_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const SAS_LENGTH = 8;

/** All `a=fingerprint:` values in an SDP, normalised ("sha-256 AB:CD:…"), unique, in order. */
export function sdpFingerprints(sdp: string): string[] {
  const out: string[] = [];
  for (const line of sdp.split(/\r?\n/)) {
    const m = /^a=fingerprint:(\S+)\s+([0-9A-Fa-f:]+)\s*$/.exec(line);
    if (!m) continue;
    const fp = `${m[1].toLowerCase()} ${m[2].toUpperCase()}`;
    if (!out.includes(fp)) out.push(fp);
  }
  return out;
}

/**
 * `XXXX-XXXX` from SHA-256(sort([fpLocal, fpRemote]).join("|")). Each of the first 8 hash
 * bytes picks one of 31 characters (byte mod 31; the bias is under 1% and irrelevant here).
 */
export async function securityCode(fpLocal: string, fpRemote: string): Promise<string> {
  const input = [fpLocal, fpRemote].sort().join("|");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
  let code = "";
  for (let i = 0; i < SAS_LENGTH; i++) code += SAS_ALPHABET[digest[i] % SAS_ALPHABET.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** The code for a connected RTCPeerConnection, or null when either fingerprint is missing. */
export async function securityCodeFor(pc: RTCPeerConnection): Promise<string | null> {
  const local = sdpFingerprints(pc.localDescription?.sdp ?? "")[0];
  const remote = sdpFingerprints(pc.remoteDescription?.sdp ?? "")[0];
  if (!local || !remote) return null;
  return securityCode(local, remote);
}
