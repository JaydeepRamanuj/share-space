"use client";

import { File as FileIcon, Image as ImageIcon, Type, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useWakeLock } from "@/hooks/use-wake-lock";
import type { Link as DirectLink } from "@/lib/direct/connection";
import type { ConnectionPath } from "@/lib/direct/path";
import type { Transfer } from "@/lib/direct/transfer-session";
import { saveBytes } from "@/lib/file-download";
import { cn } from "@/lib/utils";
import { PathLabel } from "./path-label";
import { StatusDot } from "./security-code";
import { TransferItem } from "./transfer-item";

type Props = {
  peerLabel: "phone" | "computer";
  transfers: readonly Transfer[];
  /** Set once the session is over: who ended it. */
  ended: "self" | "peer" | null;
  /** Which way the connection runs, once known. A local path has no size limit. */
  path: ConnectionPath | undefined;
  /** "Same Wi-Fi only" ended the session because the connection left the network. */
  leftNetwork?: boolean;
  link: DirectLink | null;
  onEnd: () => void;
  onRestart: () => void;
};

export function ConnectedView(props: Props) {
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const { link, ended, transfers } = props;
  const busy = transfers.some((t) => t.status === "queued" || t.status === "sending" || t.status === "receiving");
  useWakeLock(busy && !ended);

  const sendFiles = (files: FileList | File[] | null) => {
    if (!files || !link || ended) return;
    for (const f of Array.from(files)) {
      const err = link.session.sendFile(f);
      if (err) toast.error(err);
    }
  };
  const sendText = (text: string): boolean => {
    if (!link || ended) return false;
    const err = link.session.sendText(text);
    if (err) {
      toast.error(err);
      return false;
    }
    return true;
  };
  const cancel = (id: string) => link?.session.cancel(id);
  const save = (t: Transfer) => {
    if (!t.blob) return;
    link?.files.saved(t.size);
    saveBytes(t.blob, t.name);
  };
  const inner = { ...props, sendFiles, sendText, cancel, save };

  return isDesktop ? <DesktopConnected {...inner} /> : <PhoneConnected {...inner} />;
}

type InnerProps = Props & {
  sendFiles: (files: FileList | File[] | null) => void;
  sendText: (text: string) => boolean;
  cancel: (id: string) => void;
  save: (transfer: Transfer) => void;
};

/** What fits through this connection (D-059). */
function sizeHint(path: ConnectionPath | undefined): string {
  return path === "local" ? "Any type, any size" : "Any type, up to 10 MB each. Any size on the same Wi-Fi.";
}

function StatusBanner({
  peerLabel,
  ended,
  leftNetwork,
  compact,
}: {
  peerLabel: string;
  ended: Props["ended"];
  leftNetwork?: boolean;
  compact?: boolean;
}) {
  if (ended) {
    return (
      <div role="status" className="rounded-2xl border bg-muted px-5 py-3">
        <p className="font-semibold">
          {leftNetwork
            ? "Session ended: no longer on the same Wi-Fi"
            : ended === "peer"
              ? `Your ${peerLabel} ended the session`
              : "Session ended"}
        </p>
        <p className="text-sm text-muted-foreground">Received files stay here until you leave this page.</p>
      </div>
    );
  }
  return compact ? (
    <div role="status" className="flex gap-3 rounded-2xl border border-brand-border bg-brand-bg px-5 py-3 text-brand">
      <span className="mt-2">
        <StatusDot tone="brand" />
      </span>
      <div>
        <p className="font-semibold">Connected to {peerLabel}</p>
        <p className="text-sm">Direct · nothing stored on any server</p>
      </div>
    </div>
  ) : (
    <p
      role="status"
      className="inline-flex items-center gap-3 rounded-xl border border-brand-border bg-brand-bg px-4 py-2.5 text-brand"
    >
      <StatusDot tone="brand" />
      Connected to your {peerLabel} · direct, nothing stored
    </p>
  );
}

function SessionList({
  transfers,
  peerLabel,
  cancel,
  save,
}: Pick<InnerProps, "transfers" | "peerLabel" | "cancel" | "save">) {
  if (transfers.length === 0) {
    return <p className="text-sm text-caption">Nothing sent yet. Files and text you send or receive show up here.</p>;
  }
  return (
    <ul aria-live="polite" className="flex flex-col gap-3">
      {transfers.map((t) => (
        <TransferItem key={t.id} transfer={t} peerLabel={peerLabel} onCancel={cancel} onSave={save} />
      ))}
    </ul>
  );
}

function EndedActions({ onRestart }: { onRestart: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Button variant="outline" asChild className="h-12 rounded-xl text-base">
        <Link href="/">Home</Link>
      </Button>
      <Button className="h-12 rounded-xl text-base" onClick={onRestart}>
        Start again
      </Button>
    </div>
  );
}

function PhoneConnected({
  peerLabel,
  transfers,
  ended,
  path,
  leftNetwork,
  onEnd,
  onRestart,
  sendFiles,
  sendText,
  cancel,
  save,
}: InnerProps) {
  const photos = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [textOpen, setTextOpen] = useState(false);
  const [text, setText] = useState("");

  const tile = "flex h-24 flex-col items-center justify-center gap-2 rounded-2xl border bg-card text-base font-medium hover:bg-muted disabled:opacity-50";

  return (
    <main className="flex flex-1 flex-col gap-5 px-5 pt-2 pb-6">
      <h1 className="sr-only">Direct transfer</h1>
      <StatusBanner peerLabel={peerLabel} ended={ended} leftNetwork={leftNetwork} compact />
      {!ended && (
        <div className="flex flex-col gap-1">
          <PathLabel path={path} />
          <p className="text-sm text-caption">{sizeHint(path)}</p>
        </div>
      )}
      {!ended && (
        <div className="grid grid-cols-3 gap-3">
          <button type="button" className={tile} onClick={() => photos.current?.click()}>
            <ImageIcon className="size-6" aria-hidden />
            Photos
          </button>
          <button type="button" className={tile} onClick={() => files.current?.click()}>
            <FileIcon className="size-6" aria-hidden />
            Files
          </button>
          <button type="button" className={tile} onClick={() => setTextOpen(true)}>
            <Type className="size-6" aria-hidden />
            Text
          </button>
          <HiddenFileInput inputRef={photos} accept="image/*,video/*" label="Choose photos" onFiles={sendFiles} />
          <HiddenFileInput inputRef={files} label="Choose files" onFiles={sendFiles} />
        </div>
      )}
      <section aria-labelledby="session-title" className="flex flex-col gap-3">
        <h2 id="session-title" className="text-sm font-medium tracking-wider text-caption uppercase">
          This session
        </h2>
        <SessionList transfers={transfers} peerLabel={peerLabel} cancel={cancel} save={save} />
      </section>
      <div className="mt-auto pt-4">
        {ended ? (
          <EndedActions onRestart={onRestart} />
        ) : (
          <Button variant="outline" className="h-12 w-full rounded-xl text-base" onClick={onEnd}>
            End session
          </Button>
        )}
      </div>
      <Sheet open={textOpen} onOpenChange={setTextOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl">
          <SheetHeader>
            <SheetTitle>Send text</SheetTitle>
            <SheetDescription>Goes straight to your {peerLabel}.</SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-col gap-3 px-4 pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (sendText(text)) {
                setText("");
                setTextOpen(false);
              }
            }}
          >
            <Textarea
              aria-label="Text to send"
              placeholder="Paste text or a link"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-32 text-base"
            />
            <Button type="submit" className="h-12 rounded-xl text-base" disabled={!text.trim()}>
              Send
            </Button>
          </form>
        </SheetContent>
      </Sheet>
    </main>
  );
}

function DesktopConnected({
  peerLabel,
  transfers,
  ended,
  path,
  leftNetwork,
  onEnd,
  onRestart,
  sendFiles,
  sendText,
  cancel,
  save,
}: InnerProps) {
  const files = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);

  const submitText = () => {
    if (sendText(text)) setText("");
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-10">
      <h1 className="sr-only">Direct transfer</h1>
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <StatusBanner peerLabel={peerLabel} ended={ended} leftNetwork={leftNetwork} />
          <PathLabel path={path} className="px-1" />
        </div>
        {!ended && (
          <Button variant="outline" className="h-11 shrink-0 px-5" onClick={onEnd}>
            End session
          </Button>
        )}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        {ended ? (
          <div className="flex h-fit flex-col gap-4 rounded-2xl border bg-card p-8">
            <p className="text-muted-foreground">Start again to send more.</p>
            <div className="max-w-sm">
              <EndedActions onRestart={onRestart} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                sendFiles(e.dataTransfer.files);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed bg-card px-6 py-14 text-center",
                dragging && "border-brand bg-brand-bg",
              )}
            >
              <span className="flex size-14 items-center justify-center rounded-xl bg-muted">
                <Upload className="size-6" aria-hidden />
              </span>
              <p className="text-lg font-semibold">Drop files to send to your {peerLabel}</p>
              <p className="text-muted-foreground">{sizeHint(path)}</p>
              <Button className="mt-1 h-11 px-5" onClick={() => files.current?.click()}>
                Choose files
              </Button>
              <HiddenFileInput inputRef={files} label="Choose files" onFiles={sendFiles} />
            </div>
            <form
              className="rounded-2xl border bg-card p-3"
              onSubmit={(e) => {
                e.preventDefault();
                submitText();
              }}
            >
              <Textarea
                aria-label="Text to send"
                placeholder="Or paste text or a link to send"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    submitText();
                  }
                }}
                className="min-h-20 resize-none border-0 shadow-none focus-visible:ring-0"
              />
              <div className="flex justify-end">
                <Button type="submit" className="h-10 px-5" disabled={!text.trim()}>
                  Send
                </Button>
              </div>
            </form>
          </div>
        )}
        <section aria-labelledby="session-title" className="flex h-fit flex-col gap-4 rounded-2xl border bg-card p-5">
          <h2 id="session-title" className="text-lg font-semibold">
            This session
          </h2>
          <SessionList transfers={transfers} peerLabel={peerLabel} cancel={cancel} save={save} />
        </section>
      </div>
    </main>
  );
}

function HiddenFileInput({
  inputRef,
  accept,
  label,
  onFiles,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  accept?: string;
  label: string;
  onFiles: (files: FileList | null) => void;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept={accept}
      aria-label={label}
      className="hidden"
      onChange={(e) => {
        onFiles(e.target.files);
        e.target.value = "";
      }}
    />
  );
}
