"use client";

import { MessageSquareDashed } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useCountdown } from "@/hooks/use-countdown";
import { ApiError, getRoom } from "@/lib/api-client";
import { joinedKey, NICK_KEY, readStorage, writeStorage } from "@/lib/storage-keys";
import type { RoomMeta } from "@/lib/validation";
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
    if (err.status === 404) return "not_found";
    if (err.status === 410) return /deleted/i.test(err.message) ? "deleted" : "expired";
  }
  return "error";
}

export function RoomView({ roomId }: { roomId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [link, setLink] = useState("");
  const [joined, setJoined] = useState<boolean | null>(null);
  const [nickname, setNickname] = useState("");
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const load = useCallback(
    async (opts: { background?: boolean } = {}) => {
      if (!opts.background) setState({ kind: "loading" });
      try {
        const t0 = Date.now();
        const meta = await getRoom(roomId);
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
    [roomId],
  );

  // Read browser-only state once mounted. The link (with #key) is built locally and never sent.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from browser-only APIs after mount
    setLink(`${window.location.origin}/room/${roomId}${window.location.hash}`);
    setNickname(readStorage("local", NICK_KEY) ?? "");
    setJoined(readStorage("session", joinedKey(roomId)) === "1");
    void load();
  }, [roomId, load]);

  // Re-check when the tab becomes visible again (expired or deleted while away).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load({ background: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const remainingMs = useCountdown(
    state.kind === "ready" ? state.meta.expiresAt : null,
    state.kind === "ready" ? state.clockOffsetMs : 0,
  );
  const expired = state.kind === "ready" && remainingMs === 0;

  if (state.kind === "loading" || joined === null) return <RoomLoading />;
  if (state.kind === "status") {
    return <RoomStatusScreen status={state.status} onRetry={state.status === "error" ? () => load() : undefined} />;
  }
  if (expired || remainingMs === null) return <RoomStatusScreen status="expired" />;

  function onJoin(name: string) {
    writeStorage("local", NICK_KEY, name);
    writeStorage("session", joinedKey(roomId), "1");
    setNickname(name);
    setJoined(true);
  }

  if (!joined && !isDesktop) {
    return <NicknameScreen initialNickname={nickname} remainingMs={remainingMs} onJoin={onJoin} />;
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <RoomHeader roomId={roomId} remainingMs={remainingMs} link={link} />
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <main aria-label="Room feed" className="flex min-w-0 flex-col">
          <div
            aria-live="polite"
            className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-16 text-center"
            data-testid="feed-empty"
          >
            <MessageSquareDashed className="size-8 text-caption" aria-hidden />
            <p className="font-medium">Nothing here yet. Post the first message.</p>
            <p className="text-sm text-caption">
              {joined && nickname ? `You're in as ${nickname}. ` : ""}Messages and files arrive in the next update.
            </p>
          </div>
        </main>
        <aside aria-label="Room details" className="hidden flex-col gap-6 lg:flex">
          <InvitePanel link={link} roomId={roomId} />
          <StoragePanel meta={state.meta} />
        </aside>
      </div>
      {!joined && isDesktop && (
        <NicknameDialog initialNickname={nickname} remainingMs={remainingMs} onJoin={onJoin} />
      )}
    </div>
  );
}
