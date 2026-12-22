import { Progress } from "@/components/ui/progress";
import { formatMB } from "@/lib/format";
import type { RoomMeta } from "@/lib/validation";

export function StoragePanel({ meta }: { meta: RoomMeta }) {
  const { fileCount, totalBytes, limits } = meta;
  return (
    <section aria-labelledby="storage-title" className="rounded-2xl border bg-card p-6">
      <h2 id="storage-title" className="mb-4 text-lg font-semibold">
        Room storage
      </h2>
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Files</span>
            <span className="font-medium">
              {fileCount} of {limits.maxFilesPerRoom}
            </span>
          </div>
          <Progress
            value={(fileCount / limits.maxFilesPerRoom) * 100}
            aria-label="Files used"
            className="h-1.5 [&>[data-slot=progress-indicator]]:bg-brand"
          />
        </div>
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Space</span>
            <span className="font-medium">
              {formatMB(totalBytes)} of {formatMB(limits.maxRoomBytes)} MB
            </span>
          </div>
          <Progress
            value={(totalBytes / limits.maxRoomBytes) * 100}
            aria-label="Space used"
            className="h-1.5 [&>[data-slot=progress-indicator]]:bg-brand"
          />
        </div>
        <p className="text-sm text-caption">Max {formatMB(limits.maxFileBytes)} MB per file</p>
      </div>
    </section>
  );
}
