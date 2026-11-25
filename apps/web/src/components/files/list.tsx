import { m } from "@kipivo/i18n/messages";
import { getLocale } from "@kipivo/i18n/runtime";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { FolderIcon } from "@kipivo/ui/icons";
import { filesEndpoint, type FileList, type PersonalFile } from "@/features/files/use-file-space";
import { formatSize } from "./format-size";

interface FileListProps {
  items: FileList["items"] | undefined;
  busy: boolean;
  onRetry: () => void;
  onDelete: (file: PersonalFile) => void;
}

export function FileListView({ items, busy, onRetry, onDelete }: FileListProps) {
  const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" });

  return (
    <section aria-label={m.filesList()} className="overflow-hidden rounded-xl border bg-card">
      {!items ? (
        <div className="p-5">
          <Button variant="outline" onClick={onRetry}>
            {m.filesRetry()}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
          <FolderIcon aria-hidden="true" className="size-5" />
          <p>{m.filesEmpty()}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 p-4 sm:flex-nowrap sm:px-5"
            >
              <div className="flex min-w-0 items-start gap-3">
                <FolderIcon
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                />
                <div className="min-w-0">
                  <p className="font-medium break-words" dir="auto">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {m.filesMetadata({
                      size: formatSize(item.size),
                      date: date.format(new Date(item.createdAt)),
                    })}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <a
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  href={`${filesEndpoint}/${item.id}/content`}
                  download={item.name}
                >
                  {m.filesDownload()}
                </a>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDelete(item)}>
                  {m.filesDelete()}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
