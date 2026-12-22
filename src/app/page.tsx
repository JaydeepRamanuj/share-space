import { ArrowRight, Check, Clock, KeyRound, Lock } from "lucide-react";
import Link from "next/link";
import { SiteHeader } from "@/components/common/site-header";
import { CreateRoomCard } from "@/components/home/create-room-card";
import { InstallBanner } from "@/components/home/install-banner";
import { DirectTransferCard } from "@/components/home/direct-transfer-card";
import { YourRoomsCard } from "@/components/home/your-rooms-card";
import { getDurationBounds } from "@/lib/env";

const TRUST = [
  { icon: KeyRound, title: "The key stays in your link", text: "Our server only ever sees scrambled data." },
  { icon: Clock, title: "Gone when time is up", text: "Messages and files are deleted at expiry." },
  { icon: Check, title: "No sign-up", text: "Open, share, done. Up to 10 MB per file." },
];

export default function HomePage() {
  const bounds = getDurationBounds();
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-12 pb-16 sm:px-6 sm:pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-brand-border bg-brand-bg px-4 py-1.5 text-sm text-brand">
            <Lock className="size-4" aria-hidden />
            End-to-end encrypted · No accounts
          </p>
          <h1 className="mt-6 text-4xl font-bold tracking-tight text-balance sm:text-6xl">
            Share anything between your devices and friends
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-pretty text-muted-foreground">
            Text, code and files. Encrypted in your browser, deleted automatically when the timer runs out.
          </p>
        </div>

        <InstallBanner />

        <div className="mt-12 grid gap-6 sm:mt-16 lg:grid-cols-2">
          <CreateRoomCard bounds={bounds} />
          <DirectTransferCard />
        </div>

        <div className="mt-6">
          <YourRoomsCard />
        </div>

        <ul className="mt-12 grid gap-6 sm:grid-cols-3">
          {TRUST.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <Icon className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-8">
          <Link
            href="/how-it-works"
            className="inline-flex items-center gap-1.5 rounded-md text-brand underline-offset-4 hover:underline"
          >
            How it works and what happens to your data
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </p>
      </main>
    </>
  );
}
