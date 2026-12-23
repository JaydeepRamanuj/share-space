import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";
import { ProfileButton } from "./profile-panel";

export function SiteHeader() {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Below 400 px only the mark shows, so the profile button fits (D-052). */}
        <Logo wordmarkClassName="max-[399px]:hidden" />
        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-4">
          <Link
            href="/how-it-works"
            className="inline-flex h-10 items-center rounded-md px-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground"
          >
            How it works
          </Link>
          <Button asChild variant="outline" className="h-10 px-3 sm:px-4">
            <Link href="/direct">
              Direct<span className="hidden sm:inline">&nbsp;transfer</span>
            </Link>
          </Button>
          <ProfileButton />
        </nav>
      </div>
    </header>
  );
}
