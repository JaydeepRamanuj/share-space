"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { StatusScreen } from "@/components/common/status-screen";
import { Button } from "@/components/ui/button";

/**
 * Error boundary for every page below the root layout. Shows no error details and logs
 * nothing: a message or stack could contain room data, and `location.href` holds the key.
 */
export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <StatusScreen
      icon={CircleAlert}
      title="Something went wrong"
      text="This page hit an unexpected problem. Try again, or go back home. Your rooms are not affected."
      testId="error-boundary"
      actions={
        <>
          <Button variant="outline" className="h-11 px-5" onClick={() => retry()}>
            Try again
          </Button>
          <Button asChild className="h-11 px-5">
            <Link href="/">Go home</Link>
          </Button>
        </>
      }
    />
  );
}
