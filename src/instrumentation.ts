/**
 * Runs once when a server instance starts. In production it refuses to start with local
 * drivers or missing credentials (docs/specs/01-architecture.md), so a misconfigured
 * deploy fails loudly instead of on the first request. Messages name variables only.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertProductionConfig } = await import("@/lib/env");
  assertProductionConfig();
}
