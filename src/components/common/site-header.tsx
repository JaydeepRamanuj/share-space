import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";

export function SiteHeader() {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-4">
          <Link
            href="/how-it-works"
            className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
          >
            How it works
          </Link>
          <Button asChild variant="outline" className="h-10 px-4">
            <Link href="/direct">Direct transfer</Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}
