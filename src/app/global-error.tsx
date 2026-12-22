"use client";

import "./globals.css";

/**
 * Last-resort boundary for errors in the root layout. It replaces the whole document, so it
 * keeps to plain markup. Shows and logs no error details (they could contain room data).
 */
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col items-center justify-center gap-4 px-4 text-center font-sans">
        <title>Something went wrong · share-space</title>
        <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
        <p className="max-w-md text-muted-foreground">
          share-space couldn&apos;t load. Check your connection and try again.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="h-11 rounded-md border px-5 text-sm font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Try again
          </button>
          {/* A full reload, not client navigation: the app shell itself failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="flex h-11 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Go home
          </a>
        </div>
      </body>
    </html>
  );
}
