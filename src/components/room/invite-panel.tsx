"use client";

import { QRCodeSVG } from "qrcode.react";
import { CopyLinkButton } from "./copy-link-button";

/** QR code + link + copy. The link includes the #key; it is rendered locally and never sent anywhere. */
export function InviteContent({ link, roomId }: { link: string; roomId: string }) {
  const display = (() => {
    try {
      const url = new URL(link);
      return `${url.host}/room/${roomId.slice(0, 4)}…#…`;
    } catch {
      return "Room link";
    }
  })();

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="mx-auto rounded-xl border bg-white p-3">
        <QRCodeSVG
          value={link}
          size={176}
          level="M"
          marginSize={0}
          title="QR code for the room link"
          data-testid="invite-qr"
        />
      </div>
      <div className="flex gap-2">
        <p
          className="flex h-11 min-w-0 flex-1 items-center rounded-lg bg-muted px-3 font-mono text-sm text-muted-foreground"
          aria-label="Room link (shortened)"
        >
          <span className="truncate">{display}</span>
        </p>
        <CopyLinkButton link={link} />
      </div>
      <p className="text-sm text-caption">
        The part after # is the key. Anyone with this link can read and post.
      </p>
    </div>
  );
}

export function InvitePanel({ link, roomId }: { link: string; roomId: string }) {
  return (
    <section aria-labelledby="invite-title" className="rounded-2xl border bg-card p-6">
      <h2 id="invite-title" className="mb-4 text-lg font-semibold">
        Invite people
      </h2>
      <InviteContent link={link} roomId={roomId} />
    </section>
  );
}
