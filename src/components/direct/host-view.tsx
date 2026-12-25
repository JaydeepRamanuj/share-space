"use client";

import { CircleAlert, Loader2, Monitor } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { useCountdown } from "@/hooks/use-countdown";
import { useDeviceStore } from "@/hooks/use-device-store";
import { useDirectHost } from "@/hooks/use-direct";
import type { PeerDetails } from "@/lib/direct/connection";
import { updateSettings } from "@/lib/device-store";
import { describePeer } from "@/lib/direct/device-info";
import type { ConnectionPath } from "@/lib/direct/path";
import { DIRECT, formatPin } from "@/lib/direct/protocol";
import { ConnectedView } from "./connected-view";
import { PathLabel } from "./path-label";
import { SecurityCode, StatusDot } from "./security-code";

/** "Show a PIN" side (usually the phone). */
export function HostView() {
  const { loaded, settings } = useDeviceStore();
  /** "Allow internet" after a refusal: off for this visit, the stored choice stays. */
  const [allowInternet, setAllowInternet] = useState(false);
  const localOnly = !allowInternet && (settings.directLocalOnly ?? false);
  const { state, host, retry } = useDirectHost(loaded ? localOnly : null);

  switch (state.phase) {
    case "starting":
    case "pin":
      // One screen for both, so the switch keeps its place and focus while a new PIN is made.
      return (
        <PinScreen
          pin={state.phase === "pin" ? state : null}
          localOnly={loaded ? localOnly : null}
          onLocalOnly={(on) => {
            setAllowInternet(false);
            void updateSettings({ directLocalOnly: on });
          }}
        />
      );
    case "connecting":
      return <Centered><Busy label="A computer is connecting…" /></Centered>;
    case "approve":
      return (
        <ApproveScreen
          code={state.code}
          peer={state.peer}
          path={state.path}
          onApprove={() => host.current?.approve()}
          onDecline={() => host.current?.decline()}
        />
      );
    case "connected":
    case "ended":
      return (
        <ConnectedView
          peerLabel="computer"
          transfers={state.transfers}
          ended={state.phase === "ended" ? state.by : null}
          path={state.phase === "connected" ? state.path : undefined}
          leftNetwork={state.phase === "ended" && state.notLocal}
          link={host.current?.currentLink ?? null}
          onEnd={() => host.current?.end()}
          onRestart={retry}
        />
      );
    case "error":
      return (
        <Centered>
          <div role="alert" className="flex max-w-md flex-col items-center gap-4 text-center">
            <p className="text-lg font-semibold">{state.notLocal ? "Not on the same Wi-Fi" : "Something went wrong"}</p>
            <p className="text-muted-foreground">{state.message}</p>
            <div className="flex flex-wrap justify-center gap-3">
              {state.notLocal && (
                <Button
                  variant="outline"
                  className="h-11 px-5"
                  onClick={() => {
                    setAllowInternet(true);
                    host.current?.setLocalOnly(false);
                    retry();
                  }}
                >
                  Allow internet
                </Button>
              )}
              <Button className="h-11 px-5" onClick={retry}>
                Show a new PIN
              </Button>
            </div>
          </div>
        </Centered>
      );
  }
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 py-10">
      {/* Busy and error states have no visible title. */}
      <h1 className="sr-only">Direct transfer</h1>
      {children}
    </main>
  );
}

function Busy({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" aria-hidden />
      {label}
    </p>
  );
}

function PinScreen({
  pin,
  localOnly,
  onLocalOnly,
}: {
  /** Null while a PIN is being made. */
  pin: { pin: string; expiresAt: number; notice?: string } | null;
  /** Null until the stored choice is loaded. */
  localOnly: boolean | null;
  onLocalOnly: (on: boolean) => void;
}) {
  return (
    <Centered>
      <div className="flex w-full max-w-md flex-col items-center gap-8">
        <p className="text-center text-lg text-muted-foreground">
          On your computer, open <strong className="text-foreground">share-space</strong>
          <br />
          and choose <strong className="text-foreground">Enter a PIN</strong>
        </p>
        <section aria-labelledby="pin-label" className="w-full rounded-2xl border bg-card px-6 py-8 text-center">
          <h2 id="pin-label" className="text-sm font-medium tracking-wider text-caption uppercase">
            Your PIN
          </h2>
          {pin ? (
            <PinCountdown key={pin.pin} pin={pin.pin} expiresAt={pin.expiresAt} />
          ) : (
            <div className="flex h-[124px] items-center justify-center">
              <Busy label="Getting a PIN…" />
            </div>
          )}
        </section>
        <LocalOnlySwitch checked={localOnly} onChange={onLocalOnly} />
        <p role="status" className={pin ? "flex items-center gap-3 text-muted-foreground" : "invisible"}>
          <StatusDot />
          Waiting for your computer…
        </p>
        {pin?.notice && <p className="text-center text-sm text-caption">{pin.notice}</p>}
      </div>
    </Centered>
  );
}

function PinCountdown({ pin, expiresAt }: { pin: string; expiresAt: number }) {
  const left = useCountdown(expiresAt, 0) ?? DIRECT.pinTtlMs;
  const secs = Math.ceil(left / 1000);
  const label = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <>
      <p data-testid="pin" data-pin={pin} className="mt-4 font-mono text-5xl font-bold tracking-wider whitespace-nowrap min-[400px]:text-6xl">
        {formatPin(pin)}
      </p>
      <Progress
        value={(left / DIRECT.pinTtlMs) * 100}
        aria-label="Time until a new PIN"
        className="mt-6 h-1.5 [&>[data-slot=progress-indicator]]:bg-brand"
      />
      <p className="mt-3 text-sm text-caption">New PIN in {label}</p>
    </>
  );
}

/** Refuse any connection that isn't on this network (docs/specs/13-local-transfer.md §13.2). */
function LocalOnlySwitch({ checked, onChange }: { checked: boolean | null; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex w-full items-start justify-between gap-4">
      <div className="space-y-1">
        <Label htmlFor={id}>Same Wi-Fi only</Label>
        <p id={`${id}-hint`} className="text-sm text-caption">
          Only connect to devices on your local network. Changing this makes a new PIN.
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        disabled={checked === null}
        checked={checked ?? false}
        onCheckedChange={onChange}
        className="mt-0.5"
      />
    </div>
  );
}

function ApproveScreen({
  code,
  peer,
  path,
  onApprove,
  onDecline,
}: {
  code: string;
  peer: PeerDetails;
  path: ConnectionPath | undefined;
  onApprove: () => void;
  onDecline: () => void;
}) {
  const summary = describePeer(peer);
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-10 pb-6 md:justify-center">
      <div className="flex flex-1 flex-col justify-center gap-5 md:flex-none">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-info-bg text-info">
          <Monitor className="size-7" aria-hidden />
        </span>
        <h1 className="text-3xl font-bold tracking-tight">A computer wants to connect</h1>
        {summary && (
          <div data-testid="peer-details" className="flex flex-col gap-1">
            <p className="font-medium break-words">{summary}</p>
            <p className="text-sm text-caption">
              Reported by the other device and can be faked. The security code is what proves it&apos;s your device.
            </p>
          </div>
        )}
        <PathLabel path={path} />
        <p className="text-muted-foreground">Only approve if the code below is exactly what your computer shows.</p>
        <section aria-label="Security code" className="rounded-2xl border bg-card px-6 py-6 text-center">
          <p className="text-sm font-medium tracking-wider text-caption uppercase">Security code</p>
          <SecurityCode code={code} className="mt-2" />
        </section>
        <p className="flex gap-3 text-sm text-muted-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Codes don&apos;t match? Decline. Someone else may have guessed your PIN.
        </p>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-3">
        <Button
          variant="outline"
          className="h-12 rounded-xl border-destructive-border text-base text-destructive hover:text-destructive"
          onClick={onDecline}
        >
          Decline
        </Button>
        <Button className="h-12 rounded-xl text-base" onClick={onApprove}>
          Approve
        </Button>
      </div>
    </main>
  );
}
