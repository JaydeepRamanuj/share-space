// Local PeerJS signalling server for development and e2e tests (the public 0.peerjs.com
// may be unreachable). Usage: node scripts/peer-server.mjs [port]  → http://localhost:<port>/peerjs
import { PeerServer } from "peer";

const port = Number(process.argv[2] ?? process.env.PEER_PORT ?? 9000);
PeerServer({ port, host: process.env.PEER_HOST ?? "127.0.0.1", path: "/peerjs", allow_discovery: false }, () => {
  console.log(`PeerJS server on http://localhost:${port}/peerjs`);
});
