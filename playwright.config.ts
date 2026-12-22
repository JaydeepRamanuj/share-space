import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
/** Local PeerJS signalling server for the direct-transfer tests (D-033). */
const PEER_PORT = Number(process.env.E2E_PEER_PORT ?? 3199);

/**
 * E2E runs against a production build with local drivers (docs/specs/11-testing.md, D-012).
 * Chromium is preinstalled in cloud sessions; never run `playwright install` there.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 120_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: `node scripts/peer-server.mjs ${PEER_PORT}`,
      url: `http://127.0.0.1:${PEER_PORT}/peerjs`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `npm run build && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      timeout: 300_000,
      // Always start fresh: a reused server can serve chunks from an older build.
      reuseExistingServer: false,
      env: {
        STORAGE_DRIVER: "memory",
        BLOB_DRIVER: "local",
        SCHEDULER_DRIVER: "local",
        E2E_LOCAL_DRIVERS: "1",
        DEV_ALLOW_SHORT_ROOMS: "1",
        RATE_LIMIT_ROOM_CREATE: "1000",
        APP_BASE_URL: `http://localhost:${PORT}`,
        PEER_SERVER_URL: `http://127.0.0.1:${PEER_PORT}/peerjs`,
      },
    },
  ],
});
