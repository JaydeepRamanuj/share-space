import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Geist, Geist_Mono } from "next/font/google";
import { PwaManager } from "@/components/common/pwa-manager";
import { ReceivedFilesSweep } from "@/components/common/received-files-sweep";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "share-space",
  description:
    "Share text, code and files between your devices and friends. End-to-end encrypted, no accounts, deleted when the timer runs out.",
  // Room links carry the key in the fragment; never send a referrer.
  referrer: "no-referrer",
  appleWebApp: { capable: true, title: "share-space", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#fafafa",
};

/**
 * Every page renders per request so Next.js can put the CSP nonce from src/proxy.ts on its
 * scripts. A prerendered shell has no nonce and would be blocked (D-028).
 */
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster theme="light" position="top-center" />
        <PwaManager />
        <ReceivedFilesSweep />
      </body>
    </html>
  );
}
