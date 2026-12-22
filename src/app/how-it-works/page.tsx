import Link from "next/link";
import { SiteHeader } from "@/components/common/site-header";
import { Button } from "@/components/ui/button";

export const metadata = { title: "How it works · share-space" };

export default function HowItWorksPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <h1 className="text-3xl font-bold tracking-tight">How it works</h1>
        <p className="text-muted-foreground">This page is being written.</p>
        <Button asChild variant="outline" className="h-11 px-5">
          <Link href="/">Back to home</Link>
        </Button>
      </main>
    </>
  );
}
