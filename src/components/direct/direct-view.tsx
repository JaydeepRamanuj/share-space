"use client";

import { GuestView } from "./guest-view";
import { HostView } from "./host-view";

export function DirectView({ role }: { role: "host" | "guest" }) {
  // key: switching role via client navigation starts a fresh flow.
  return role === "host" ? <HostView key="host" /> : <GuestView key="guest" />;
}
