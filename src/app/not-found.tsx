import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { StatusScreen } from "@/components/common/status-screen";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found · share-space" };

export default function NotFound() {
  return (
    <StatusScreen
      icon={SearchX}
      title="Page not found"
      text="There's nothing at this address. If someone sent you a room link, check that you copied all of it."
      testId="not-found"
      actions={
        <>
          <Button asChild className="h-11 px-5">
            <Link href="/">Go home</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 px-5">
            <Link href="/how-it-works">How it works</Link>
          </Button>
        </>
      }
    />
  );
}
