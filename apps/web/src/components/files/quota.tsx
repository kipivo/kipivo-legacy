import { m } from "@kipivo/i18n/messages";
import type { FileList } from "@/features/files/use-file-space";
import { formatSize } from "./format-size";

export function StorageQuota({ quota }: { quota: FileList["quota"] }) {
  const { usedBytes, reservedBytes, limitBytes } = quota;
  return (
    <section
      aria-labelledby="files-quota-title"
      className="grid gap-2 rounded-xl border bg-card px-4 py-3 sm:px-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="files-quota-title" className="text-sm font-medium">
          {m.filesQuotaTitle()}
        </h2>
        <p id="files-quota-usage" className="text-sm text-muted-foreground tabular-nums">
          {m.filesQuotaUsage({ used: formatSize(usedBytes), limit: formatSize(limitBytes) })}
        </p>
      </div>
      <progress
        aria-labelledby="files-quota-title"
        aria-describedby={
          reservedBytes ? "files-quota-usage files-quota-reserved" : "files-quota-usage"
        }
        max={limitBytes}
        value={Math.min(usedBytes + reservedBytes, limitBytes)}
        className="block h-1.5 w-full appearance-none overflow-hidden rounded-full border-0 bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
      />
      {reservedBytes > 0 && (
        <p id="files-quota-reserved" className="text-xs text-muted-foreground">
          {m.filesQuotaReserved({ size: formatSize(reservedBytes) })}
        </p>
      )}
    </section>
  );
}
