import Link from "next/link";
import { SiteHeader } from "@/components/common/site-header";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Direct transfer · share-space" };

export default function DirectPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <h1 className="text-3xl font-bold tracking-tight">Direct transfer</h1>
        <p className="text-muted-foreground">
          Phone to computer by PIN is coming soon. For now, create a room to share between your devices.
        </p>
        <Button asChild className="h-11 px-5">
          <Link href="/">Back to home</Link>
        </Button>
      </main>
    </>
  );
}
