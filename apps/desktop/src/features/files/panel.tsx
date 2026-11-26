import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { CloseIcon, FolderIcon, PlusIcon } from "@kipivo/ui/icons";
import { useRef, useState, type DragEvent } from "react";
import { useLocalFiles } from "./use-local-files";

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LocalFilesPanel({ locale }: { locale: Locale }) {
  const options = { locale };
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { files, loading, importing, deletingId, error, importFiles, deleteFile } = useLocalFiles();

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 0) {
      void importFiles(event.dataTransfer.files);
    }
  }

  return (
    <section aria-labelledby="desktop-local-files-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="space-y-1">
          <h1 id="desktop-local-files-heading" className="text-xl font-semibold tracking-tight">
            {m.desktopFilesTitle({}, options)}
          </h1>
          <p className="text-sm text-muted-foreground">{m.desktopFilesDescription({}, options)}</p>
        </div>
        <div>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="sr-only"
            aria-label={m.desktopFilesChoose({}, options)}
            onChange={(event) => {
              if (event.target.files?.length) {
                void importFiles(event.target.files);
                event.target.value = "";
              }
            }}
          />
          <Button
            type="button"
            disabled={importing}
            onClick={() => inputRef.current?.click()}
            className="gap-1.5"
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {(importing ? m.desktopFilesImporting : m.desktopFilesImport)({}, options)}
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-6 text-center transition-colors ${
          dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20"
        }`}
      >
        <FolderIcon className="mx-auto mb-2 size-6 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-medium">{m.desktopFilesDropPrompt({}, options)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{m.desktopFilesDropHint({}, options)}</p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">{m.desktopFilesLoading({}, options)}</p>
      ) : files.length === 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">{m.desktopFilesEmpty({}, options)}</p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {files.map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span>{formatBytes(file.sizeBytes)}</span>
                  <span>·</span>
                  <span className="truncate">{file.mimeType}</span>
                  <span>·</span>
                  <code className="font-mono text-[11px]">{file.sha256.slice(0, 12)}</code>
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={deletingId === file.id}
                aria-label={m.desktopFilesDelete({ name: file.name }, options)}
                onClick={() => void deleteFile(file.id)}
                className="shrink-0 text-muted-foreground hover:text-destructive"
              >
                <CloseIcon className="size-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
