"use client";

import { encryptionUnavailable } from "@/lib/secure-context";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useFileUploads } from "@/hooks/use-file-uploads";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useCountdown } from "@/hooks/use-countdown";
import { useRoomFeed } from "@/hooks/use-room-feed";
import { ApiError, getRoom } from "@/lib/api-client";
import { importRoomKey, type RoomCrypto } from "@/lib/crypto";
import { downloadFile, loadFilePlaintext } from "@/lib/file-download";
import { roomLink, takeRoomKey } from "@/lib/room-key";
import { joinedKey, NICK_KEY, ownerKey, readStorage, removeStorage, writeStorage } from "@/lib/storage-keys";
import type { Item, RoomMeta } from "@/lib/validation";
import { DesktopComposer, PhoneComposer } from "./composer";
import { DeleteRoomDialog, OwnerPanel } from "./delete-room";
import { DropOverlay } from "./drop-overlay";
import { Feed } from "./feed";
import type { FeedEntry } from "./feed-item";
import { InvitePanel } from "./invite-panel";
import { NicknameDialog, NicknameScreen } from "./nickname-step";
import { RoomHeader } from "./room-header";
import { RoomLoading, RoomStatusScreen, type RoomStatus } from "./room-status-screen";
import { StoragePanel } from "./storage-panel";

type State =
  | { kind: "loading" }
  | { kind: "ready"; meta: RoomMeta; clockOffsetMs: number }
  | { kind: "status"; status: RoomStatus };

function statusFromError(err: unknown): RoomStatus {
  if (err instanceof ApiError) {
    if (err.status === 401) return "wrong_key";
    if (err.status === 404) return "not_found";
    if (err.status === 410) return /deleted/i.test(err.message) ? "deleted" : "expired";
  }
  return "error";
}

export function RoomView({ roomId }: { roomId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [link, setLink] = useState("");
  const [rc, setRc] = useState<RoomCrypto | null>(null);
  const [joined, setJoined] = useState<boolean | null>(null);
  const [nickname, setNickname] = useState("");
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const load = useCallback(
    async (auth: RoomCrypto, opts: { background?: boolean } = {}) => {
      if (!opts.background) setState({ kind: "loading" });
      try {
        const t0 = Date.now();
        const meta = await getRoom(auth);
        const t1 = Date.now();
        // Server clock minus client clock, assuming symmetric latency.
        const clockOffsetMs = meta.serverNow - (t0 + t1) / 2;
        setState({ kind: "ready", meta, clockOffsetMs });
      } catch (err) {
        const status = statusFromError(err);
        // A failed background refresh (e.g. briefly offline) keeps the room on screen.
        if (opts.background && status === "error") return;
        setState({ kind: "status", status });
      }
    },
    [],
  );

  // Read browser-only state once mounted: take the key from the fragment (and drop it from
  // the address bar), import it, then load the room. The link is rebuilt locally, never sent.
  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from browser-only APIs after mount
    setNickname(readStorage("local", NICK_KEY) ?? "");
    setJoined(readStorage("session", joinedKey(roomId)) === "1");
    setOwnerToken(readStorage("local", ownerKey(roomId)));
    const key = takeRoomKey(roomId);
    if (encryptionUnavailable(window)) {
      setState({ kind: "status", status: "insecure" });
      return;
    }
    if (!key) {
      setState({ kind: "status", status: "missing_key" });
      return;
    }
    importRoomKey(roomId, key).then(
      (imported) => {
        if (cancelled) return;
        setLink(roomLink(roomId, key));
        setRc(imported);
        void load(imported);
      },
      () => {
        // Malformed key: no token can be derived. Ask without one so an unknown room still
        // shows "not found" (404 comes before the token check); an existing room gives 401.
        getRoom({ roomId, accessToken: "" }).then(
          () => !cancelled && setState({ kind: "status", status: "wrong_key" }),
          (err: unknown) => !cancelled && setState({ kind: "status", status: statusFromError(err) }),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [roomId, load]);

  // Re-check when the tab becomes visible again (expired or deleted while away).
  useEffect(() => {
    if (!rc) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(rc, { background: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [rc, load]);

  const remainingMs = useCountdown(
    state.kind === "ready" ? state.meta.expiresAt : null,
    state.kind === "ready" ? state.clockOffsetMs : 0,
  );
  const expired = state.kind === "ready" && remainingMs === 0;
  const clockOffsetMs = state.kind === "ready" ? state.clockOffsetMs : 0;

  const onGone = useCallback(() => {
    if (rc) void load(rc, { background: true });
  }, [rc, load]);
  const feed = useRoomFeed({ rc, enabled: state.kind === "ready" && !expired, onGone });
  const { addItems, rememberMine } = feed;

  const onStored = useCallback(
    (item: Item) => {
      rememberMine(item.id);
      void addItems([item]);
    },
    [addItems, rememberMine],
  );
  const uploads = useFileUploads({
    rc,
    nickname,
    meta: state.kind === "ready" ? state.meta : null,
    onStored,
    onGone,
  });

  // Keep the storage card current: refresh room meta whenever the number of files changes.
  const fileItemCount = feed.items.filter((i) => i.kind === "file").length;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- background load sets state after a fetch
    if (rc && fileItemCount > 0) void load(rc, { background: true });
  }, [rc, fileItemCount, load]);

  const entries = useMemo<FeedEntry[]>(() => {
    const sent: FeedEntry[] = feed.items.map((item) => {
      const common = {
        id: item.id,
        nickname: item.meta?.nickname ?? "Someone",
        mine: feed.mine.has(item.id),
        // Server time → this device's clock.
        createdAt: item.createdAt - clockOffsetMs,
        status: "sent" as const,
      };
      if (item.kind === "file") {
        const m = item.meta;
        return {
          ...common,
          kind: "file" as const,
          file: m?.fileName
            ? { name: m.fileName, size: m.size ?? item.fileSize ?? 0, mime: m.mime ?? "application/octet-stream" }
            : null,
        };
      }
      return {
        ...common,
        kind: "text" as const,
        text: item.meta ? item.text : null,
        snippet: item.meta?.type === "snippet" ? (item.meta.language ?? "plaintext") : undefined,
      };
    });
    const pending: FeedEntry[] = feed.pending.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      mine: true,
      createdAt: p.createdAt,
      kind: "text",
      text: p.text,
      snippet: p.snippet,
      status: p.status,
      error: p.error,
    }));
    const uploading: FeedEntry[] = uploads.tasks.map((t) => ({
      id: t.key,
      nickname: t.nickname,
      mine: true,
      createdAt: t.createdAt,
      kind: "file",
      file: { name: t.fileName, size: t.size, mime: t.mime },
      upload: { stage: t.stage, progress: t.progress, canRetry: t.canRetry },
      status: t.stage === "failed" ? "failed" : "sending",
      error: t.error,
    }));
    return [...sent, ...pending, ...uploading];
  }, [feed.items, feed.pending, feed.mine, uploads.tasks, clockOffsetMs]);

  const uploadKeys = useMemo(() => new Set(uploads.tasks.map((t) => t.key)), [uploads.tasks]);

  if (state.kind === "loading" || joined === null) return <RoomLoading />;
  if (state.kind === "status") {
    return <RoomStatusScreen status={state.status} onRetry={state.status === "error" && rc ? () => load(rc) : undefined} />;
  }
  if (expired || remainingMs === null) return <RoomStatusScreen status="expired" />;

  function onJoin(name: string) {
    writeStorage("local", NICK_KEY, name);
    writeStorage("session", joinedKey(roomId), "1");
    setNickname(name);
    setJoined(true);
  }

  const send = (text: string, snippet?: string) => feed.send(text, nickname, snippet);

  function onFiles(files: File[]) {
    const res = uploads.addFiles(files);
    for (const message of new Set(res.errors)) toast.error(message);
  }

  async function onDownload(entry: FeedEntry) {
    if (!rc || entry.kind !== "file" || !entry.file) return;
    await downloadFile(rc, entry.id, entry.file.name);
  }

  function onLoadFile(entry: FeedEntry) {
    if (!rc) return Promise.reject(new Error("No room key"));
    return loadFilePlaintext(rc, entry.id);
  }

  function onDeleted(result: "deleted" | "gone") {
    removeStorage("local", ownerKey(roomId));
    setOwnerToken(null);
    setDeleteOpen(false);
    if (result === "deleted") setState({ kind: "status", status: "deleted" });
    else if (rc) void load(rc, { background: true });
  }
  const onDelete = ownerToken ? () => setDeleteOpen(true) : undefined;

  const onRetry = (id: string) => (uploadKeys.has(id) ? uploads.retry(id) : void feed.retry(id));
  const onDiscard = (id: string) => (uploadKeys.has(id) ? uploads.discard(id) : feed.discard(id));

  if (!joined && !isDesktop) {
    return <NicknameScreen initialNickname={nickname} remainingMs={remainingMs} onJoin={onJoin} />;
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <RoomHeader roomId={roomId} remainingMs={remainingMs} link={link} onDelete={onDelete} />
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-8 px-4 py-5 sm:px-6 md:py-8 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <main aria-label="Room feed" className="flex min-w-0 flex-col gap-6">
          <Feed
            entries={entries}
            loaded={feed.loaded}
            offline={feed.offline}
            compact={!isDesktop}
            nickname={joined ? nickname : ""}
            onRetry={onRetry}
            onDiscard={onDiscard}
            onDownload={onDownload}
            onLoadFile={onLoadFile}
          />
          {isDesktop && <DesktopComposer onSend={send} onFiles={onFiles} disabled={!joined} />}
        </main>
        <aside aria-label="Room details" className="hidden flex-col gap-6 lg:flex">
          <InvitePanel link={link} roomId={roomId} />
          <StoragePanel meta={state.meta} />
          {onDelete && <OwnerPanel onDelete={onDelete} />}
        </aside>
      </div>
      {!isDesktop && <PhoneComposer onSend={send} onFiles={onFiles} disabled={!joined} />}
      <DropOverlay enabled={joined} onFiles={onFiles} />
      {ownerToken && (
        <DeleteRoomDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          roomId={roomId}
          ownerToken={ownerToken}
          onDeleted={onDeleted}
        />
      )}
      {!joined && isDesktop && (
        <NicknameDialog initialNickname={nickname} remainingMs={remainingMs} onJoin={onJoin} />
      )}
    </div>
  );
}
