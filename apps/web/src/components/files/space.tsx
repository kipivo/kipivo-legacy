import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Input } from "@kipivo/ui/components/input";
import { useRef } from "react";
import { WorkspaceLoading } from "@/components/workspace-loading";
import { useFileSpace } from "@/features/files/use-file-space";
import { FileListView } from "./list";
import { StorageQuota } from "./quota";

export function FileSpace() {
  const input = useRef<HTMLInputElement>(null);
  const {
    space,
    busy,
    file,
    feedback,
    selected,
    deleteError,
    load,
    chooseFile,
    upload,
    selectForDeletion,
    cancelDeletion,
    remove,
  } = useFileSpace();
  const items = space?.items;

  if (!space && busy === "list") return <WorkspaceLoading label={m.filesLoading()} />;

  return (
    <div className="flex flex-col gap-5">
      {space?.quota && <StorageQuota quota={space.quota} />}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void upload(() => {
            if (input.current) input.current.value = "";
          });
        }}
        className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5"
      >
        <div className="grid min-w-0 gap-2 sm:max-w-lg sm:flex-1">
          <label className="grid gap-2 text-sm font-medium">
            <span>{m.filesChoose()}</span>
            <Input
              ref={input}
              type="file"
              disabled={!items || busy !== null}
              aria-describedby={
                space?.quota ? "files-upload-limit files-quota-usage" : "files-upload-limit"
              }
              onChange={(event) => chooseFile(event.currentTarget.files?.item(0) ?? null)}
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
      <FileListView
        items={items}
        busy={busy !== null}
        onRetry={() => void load()}
        onDelete={selectForDeletion}
      />
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) cancelDeletion();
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
            <Button variant="outline" disabled={busy === "delete"} onClick={cancelDeletion}>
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
