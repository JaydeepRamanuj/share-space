import { Globe, Waypoints, Wifi } from "lucide-react";
import { describePath, type ConnectionPath } from "@/lib/direct/path";
import { cn } from "@/lib/utils";

const ICON = { local: Wifi, internet: Globe, relay: Waypoints } as const;

/** Which way the connection runs (docs/specs/13-local-transfer.md §13.3). Nothing while unknown. */
export function PathLabel({ path, className }: { path: ConnectionPath | undefined; className?: string }) {
  if (!path) return null;
  const Icon = ICON[path];
  return (
    <p data-testid="path" data-path={path} className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {describePath(path)}
    </p>
  );
}
