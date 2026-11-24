import { maxFileBytes, type ApiClient } from "@kipivo/contract";
import { FolderIcon } from "@kipivo/ui/icons";
import { m } from "@kipivo/i18n/messages";
import { getLocale } from "@kipivo/i18n/runtime";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Input } from "@kipivo/ui/components/input";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { accountClient, errorStatus } from "@/features/account/client";

type PersonalFile = Awaited<ReturnType<ApiClient["files"]["list"]>>["items"][number];
type Operation = "list" | "upload" | "delete";

const endpoint = "/api/v1/files";

function listErrorMessage(cause: unknown) {
  return errorStatus(cause) === 503 ? m.filesStorageUnavailable() : m.filesListFailed();
}

function formatSize(bytes: number) {
  const unit =
    bytes >= 1024 * 1024
      ? { size: bytes / (1024 * 1024), label: "MiB" }
      : bytes >= 1024
        ? { size: bytes / 1024, label: "KiB" }
        : { size: bytes, label: "B" };
  const count = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(unit.size);
  return `${count} ${unit.label}`;
}

export function FileSpace() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [items, setItems] = useState<PersonalFile[]>();
  const [busy, setBusy] = useState<Operation | null>("list");
  const [feedback, setFeedback] = useState<{ text: string; error?: true }>();
  const [selected, setSelected] = useState<PersonalFile>();
  const [deleteError, setDeleteError] = useState(false);

  async function load(signal?: AbortSignal) {
    setBusy("list");
    setFeedback(undefined);
    try {
      const api = await accountClient();
      const result = await api.files.list(undefined, { signal });
      if (!signal?.aborted) setItems(result.items);
    } catch (cause) {
      if (!signal?.aborted) setFeedback({ text: listErrorMessage(cause), error: true });
    } finally {
      if (!signal?.aborted) setBusy(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > maxFileBytes) {
      setFeedback({ text: m.filesTooLarge(), error: true });
      return;
    }
    setBusy("upload");
    setFeedback(undefined);
    try {
      const response = await fetch(`${endpoint}?${new URLSearchParams({ name: file.name })}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (!response.ok) {
        setFeedback({
          text:
            response.status === 413
              ? m.filesTooLarge()
              : response.status === 503
                ? m.filesStorageUnavailable()
                : m.filesUploadFailed(),
          error: true,
        });
        return;
      }
      const uploaded: PersonalFile = await response.json();
      setItems((current) => [uploaded, ...(current ?? [])]);
      if (input.current) input.current.value = "";
      setFile(null);
      setFeedback({ text: m.filesUploaded() });
    } catch {
      setFeedback({ text: m.filesUploadFailed(), error: true });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!selected || busy) return;
    setBusy("delete");
    setDeleteError(false);
    try {
      const api = await accountClient();
      await api.files.delete({ id: selected.id }).catch((cause) => {
        if (errorStatus(cause) !== 404) throw cause;
      });
      setItems((current) => current?.filter(({ id }) => id !== selected.id));
      setSelected(undefined);
      setFeedback({ text: m.filesDeleted() });
    } catch {
      setDeleteError(true);
    } finally {
      setBusy(null);
    }
  }

  const date = new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={(event) => void upload(event)}
        className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5"
      >
        <div className="grid min-w-0 gap-2 sm:max-w-lg sm:flex-1">
          <label className="grid gap-2 text-sm font-medium">
            <span>{m.filesChoose()}</span>
            <Input
              ref={input}
              type="file"
              disabled={!items || busy !== null}
              aria-describedby="files-upload-limit"
              onChange={(event) => {
                setFile(event.currentTarget.files?.item(0) ?? null);
                setFeedback(undefined);
              }}
            />
          </label>
          <p id="files-upload-limit" className="text-xs text-muted-foreground">
            {m.filesLimit()}
          </p>
        </div>
        <Button type="submit" disabled={!file || !items || busy !== null}>
          {busy === "upload" ? m.filesUploading() : m.filesUpload()}
        </Button>
      </form>
      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={feedback.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {feedback.text}
        </p>
      )}
      <section aria-label={m.filesList()} className="overflow-hidden rounded-xl border bg-card">
        {!items ? (
          <div className="p-5">
            {busy === "list" ? (
              <p role="status" className="text-sm text-muted-foreground">
                {m.filesLoading()}
              </p>
            ) : (
              <Button variant="outline" onClick={() => void load()}>
                {m.filesRetry()}
              </Button>
            )}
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
                    href={`${endpoint}/${item.id}/content`}
                    download={item.name}
                  >
                    {m.filesDownload()}
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => {
                      setDeleteError(false);
                      setSelected(item);
                    }}
                  >
                    {m.filesDelete()}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && busy !== "delete") setSelected(undefined);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{m.filesDeleteTitle()}</DialogTitle>
            <DialogDescription className="break-words">
              {m.filesDeleteDescription({ name: selected?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {m.filesDeleteFailed()}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy === "delete"}
              onClick={() => setSelected(undefined)}
            >
              {m.filesCancel()}
            </Button>
            <Button
              variant="destructive"
              disabled={busy === "delete"}
              onClick={() => void remove()}
            >
              {busy === "delete" ? m.filesDeleting() : m.filesDelete()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
