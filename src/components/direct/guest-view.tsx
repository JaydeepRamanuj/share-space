"use client";

import { REGEXP_ONLY_DIGITS } from "input-otp";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
import { useDirectGuest } from "@/hooks/use-direct";
import { isValidPin } from "@/lib/direct/protocol";
import { ConnectedView } from "./connected-view";
import { SecurityCode, StatusDot } from "./security-code";

/**
 * Slot sizes fit six slots, the gaps and the dash inside the card from 320 px wide up
 * (docs/specs/12-v2-improvements.md §10.1): 32 px below 360 px, 40 px on phones, 64 px from sm.
 */
const SLOT =
  "size-8 rounded-lg border font-mono text-lg first:rounded-lg first:border-l last:rounded-lg min-[360px]:size-10 min-[360px]:rounded-xl min-[360px]:text-2xl min-[360px]:first:rounded-xl min-[360px]:last:rounded-xl sm:size-16 sm:text-3xl data-[active=true]:border-brand data-[active=true]:ring-brand-border";

/** "Enter a PIN" side (usually the computer). */
export function GuestView() {
  const { state, guest, connect } = useDirectGuest();
  const [pin, setPin] = useState("");

  if (state.phase === "connected" || state.phase === "ended") {
    return (
      <ConnectedView
        peerLabel="phone"
        transfers={state.transfers}
        ended={state.phase === "ended" ? state.by : null}
        path={state.phase === "connected" ? state.path : undefined}
        leftNetwork={state.phase === "ended" && state.notLocal}
        link={guest.current?.currentLink ?? null}
        onEnd={() => guest.current?.end()}
        onRestart={() => {
          setPin("");
          guest.current?.cancel();
        }}
      />
    );
  }

  if (state.phase === "waiting") {
    return (
      <Shell>
        <p role="status" className="flex items-center justify-center gap-3 text-muted-foreground">
          <StatusDot />
          Waiting for your phone to approve…
        </p>
        <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">Check this code on your phone</h1>
        <div className="mx-auto mt-6 w-fit rounded-2xl border bg-background px-8 py-5">
          <SecurityCode code={state.code} />
        </div>
        <p className="mx-auto mt-6 max-w-md text-muted-foreground">
          If your phone shows the same 8 characters, tap Approve there. This proves you&apos;re connected to your
          own phone and nobody is in between.
        </p>
        <Button variant="outline" className="mt-6 h-11 px-5" onClick={() => guest.current?.cancel()}>
          Cancel
        </Button>
      </Shell>
    );
  }

  const busy = state.phase === "connecting";
  const error = state.phase === "enter" ? state.error : undefined;
  const submit = (value: string) => {
    if (!busy && isValidPin(value)) void connect(value);
  };

  return (
    <Shell>
      <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">Enter the PIN from your phone</h1>
      <p className="mt-3 text-muted-foreground">
        On your phone, open share-space and tap <strong className="text-foreground">Show a PIN</strong>.
      </p>
      <form
        className="mt-8 flex flex-col items-center gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit(pin);
        }}
      >
        <InputOTP
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={setPin}
          onComplete={submit}
          disabled={busy}
          aria-label="6-digit PIN"
          aria-invalid={error ? true : undefined}
          containerClassName="gap-1 sm:gap-3"
        >
          <InputOTPGroup className="gap-1 min-[360px]:gap-1.5 sm:gap-3">
            {[0, 1, 2].map((i) => (
              <InputOTPSlot key={i} index={i} className={SLOT} />
            ))}
          </InputOTPGroup>
          <InputOTPSeparator className="text-border" />
          <InputOTPGroup className="gap-1 min-[360px]:gap-1.5 sm:gap-3">
            {[3, 4, 5].map((i) => (
              <InputOTPSlot key={i} index={i} className={SLOT} />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error && (
          <p role="alert" className="max-w-md text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 w-full rounded-xl text-base" disabled={busy || pin.length !== 6}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {busy ? "Connecting…" : "Connect"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-caption">PINs work once and expire after 2 minutes.</p>
      <p className="mt-2 text-sm text-caption">The phone will see your device type and network address.</p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 justify-center px-4 py-10 md:py-20">
      <div className="h-fit w-full max-w-2xl rounded-2xl border bg-card px-4 py-10 text-center sm:px-16 sm:py-14">
        {children}
      </div>
    </main>
  );
}
