"use client";

import { ShieldAlert } from "lucide-react";
import { useEncryptionUnavailable } from "@/hooks/use-encryption-unavailable";
import { INSECURE_TEXT, INSECURE_TITLE } from "@/lib/secure-context";
import { GuestView } from "./guest-view";
import { HostView } from "./host-view";

export function DirectView({ role }: { role: "host" | "guest" }) {
  const insecure = useEncryptionUnavailable();
  if (insecure) return <InsecureNotice />;
  // key: switching role via client navigation starts a fresh flow.
  return role === "host" ? <HostView key="host" /> : <GuestView key="guest" />;
}

/** The security code needs `crypto.subtle` (spec 12 §10.3). */
function InsecureNotice() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex max-w-md flex-col items-center gap-4 text-center" data-testid="insecure-context">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <ShieldAlert className="size-7" aria-hidden />
        </span>
        <h1 className="text-3xl font-bold tracking-tight">{INSECURE_TITLE}</h1>
        <p className="text-muted-foreground">{INSECURE_TEXT}</p>
      </div>
    </main>
  );
}
