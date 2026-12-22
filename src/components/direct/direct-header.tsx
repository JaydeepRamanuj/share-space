import { ChevronLeft, CircleHelp } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/common/logo";

/** Desktop: logo / Direct transfer + help link. Phone: back arrow and title (mockups). */
export function DirectHeader() {
  return (
    <>
      <header className="hidden border-b bg-card md:block">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            <Logo />
            <span aria-hidden className="text-2xl font-light text-border">
              /
            </span>
            <span className="text-muted-foreground">Direct transfer</span>
          </div>
          <Link
            href="/how-it-works#use-direct"
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
          >
            How does this work?
          </Link>
        </div>
      </header>
      <header className="flex h-16 items-center gap-2 px-2 md:hidden">
        <Link
          href="/"
          aria-label="Back to home"
          className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-muted"
        >
          <ChevronLeft className="size-6" aria-hidden />
        </Link>
        <span className="flex-1 text-lg font-semibold">Direct transfer</span>
        <Link
          href="/how-it-works#use-direct"
          aria-label="How does this work?"
          className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <CircleHelp className="size-5" aria-hidden />
        </Link>
      </header>
    </>
  );
}
