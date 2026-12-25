import { describe, expect, it } from "vitest";
import { combinePaths, connectionPathOf, pathOfPair, type ConnectionPath } from "@/lib/direct/path";

const host = (address?: string) => ({ candidateType: "host", address });

describe("pathOfPair (spec 13.1)", () => {
  it.each<[string, Parameters<typeof pathOfPair>[0], Parameters<typeof pathOfPair>[1], ConnectionPath | null]>([
    ["relay on the remote side", host("192.168.1.2"), { candidateType: "relay", address: "192.168.1.9" }, "relay"],
    ["relay on the local side", { candidateType: "relay" }, host("192.168.1.9"), "relay"],
    ["private address", host(""), host("192.168.1.9"), "local"],
    ["private address seen from a check (prflx)", host(""), { candidateType: "prflx", address: "10.0.0.7" }, "local"],
    ["public address", host(""), { candidateType: "srflx", address: "203.0.113.7" }, "internet"],
    ["public IPv6 host candidate elsewhere", host("2001:db8:1:1::5"), host("2001:db8:2:2::9"), "internet"],
    ["public IPv6 in the same /64", host("2001:db8:1:1::5"), host("2001:db8:1:1:aa:bb:cc:dd"), "local"],
    ["same /64, one side written in full", host("2001:0db8:0001:0001:0:0:0:5"), host("2001:db8:1:1::9"), "local"],
    ["public IPv6, own address hidden", host(""), host("2001:db8:2:2::9"), "internet"],
    ["mDNS name", host(""), host("1f0e2a3b-aaaa.local"), "local"],
    ["mDNS name hidden by the browser", host(""), host(""), "local"],
    ["hidden srflx", host(""), { candidateType: "srflx" }, "internet"],
    ["hidden prflx", host(""), { candidateType: "prflx", address: "" }, null],
  ])("%s", (_, local, remote, expected) => {
    expect(pathOfPair(local, remote)).toBe(expected);
  });

  it("a hidden host address is unknown when the other side offered a public host address", () => {
    const sdp = (a: string) => `v=0\r\na=candidate:1 1 udp 2113937151 ${a} 50000 typ host generation 0\r\n`;
    expect(pathOfPair(host(""), host(""), sdp("2001:db8:2:2::9"))).toBeNull();
    expect(pathOfPair(host(""), host(""), sdp("1f0e2a3b.local"))).toBe("local");
    expect(pathOfPair(host(""), host(""), sdp("192.168.1.9"))).toBe("local");
  });
});

describe("combinePaths", () => {
  it.each<[ConnectionPath | null, ConnectionPath | null, ConnectionPath | null]>([
    ["local", "relay", "relay"],
    ["relay", null, "relay"],
    ["internet", "local", "local"],
    [null, "local", "local"],
    ["internet", null, "internet"],
    [null, "internet", "internet"],
    [null, null, null],
  ])("%s + %s = %s", (a, b, expected) => {
    expect(combinePaths(a, b)).toBe(expected);
  });
});

describe("connectionPathOf", () => {
  const pc = (stats: object[]) =>
    ({
      remoteDescription: { sdp: "v=0\r\n" },
      getStats: async () => new Map(stats.map((s) => [(s as { id: string }).id, s])),
    }) as unknown as RTCPeerConnection;

  it("uses the selected pair, not the others", async () => {
    const stats = [
      { id: "T", type: "transport", selectedCandidatePairId: "P2" },
      { id: "P1", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R1", nominated: true, state: "succeeded" },
      { id: "P2", type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R2" },
      { id: "L", type: "local-candidate", candidateType: "host" },
      { id: "R1", type: "remote-candidate", candidateType: "host", address: "192.168.1.9" },
      { id: "R2", type: "remote-candidate", candidateType: "srflx", address: "203.0.113.7" },
    ];
    expect(await connectionPathOf(pc(stats))).toBe("internet");
  });

  it("is unknown without a connection, a pair or working stats", async () => {
    expect(await connectionPathOf(null)).toBeNull();
    expect(await connectionPathOf(pc([]))).toBeNull();
    const broken = { getStats: async () => Promise.reject(new Error("x")) } as unknown as RTCPeerConnection;
    expect(await connectionPathOf(broken)).toBeNull();
  });
});
