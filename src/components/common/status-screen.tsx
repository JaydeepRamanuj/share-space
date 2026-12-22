import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/common/logo";

/**
 * Full-page message with an icon, a title, a line of help and actions. Used for room states
 * (expired, deleted…), the 404 page and the error boundary, so they all look the same.
 */
export function StatusScreen({
  icon: Icon,
  title,
  text,
  actions,
  testId,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  actions: ReactNode;
  testId?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center px-4 sm:px-6">
          <Logo />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="flex max-w-md flex-col items-center gap-4 text-center" data-testid={testId}>
          <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <Icon className="size-7" aria-hidden />
          </span>
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          <p className="text-muted-foreground">{text}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">{actions}</div>
        </div>
      </main>
    </div>
  );
}
