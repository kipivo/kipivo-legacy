import { maxFileBytes, type ApiClient } from "@kipivo/contract";
import { m } from "@kipivo/i18n/messages";
import { useEffect, useState } from "react";
import { accountClient, errorStatus } from "@/features/account/client";

export type FileList = Awaited<ReturnType<ApiClient["files"]["list"]>>;
export type PersonalFile = FileList["items"][number];
type Operation = "list" | "upload" | "delete";

export const filesEndpoint = "/api/v1/files";

function listErrorMessage(cause: unknown) {
  return errorStatus(cause) === 503 ? m.filesStorageUnavailable() : m.filesListFailed();
}

export function useFileSpace() {
  const [file, setFile] = useState<File | null>(null);
  const [space, setSpace] = useState<FileList>();
  const [busy, setBusy] = useState<Operation | null>("list");
  const [feedback, setFeedback] = useState<{ text: string; error?: true }>();
  const [selected, setSelected] = useState<PersonalFile>();
  const [deleteError, setDeleteError] = useState(false);

  async function readSpace(signal?: AbortSignal) {
    const api = await accountClient();
    const result = await api.files.list(undefined, { signal });
    if (!signal?.aborted) setSpace(result);
  }

  async function load(signal?: AbortSignal) {
    setBusy("list");
    setFeedback(undefined);
    try {
      await readSpace(signal);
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

  function chooseFile(nextFile: File | null) {
    setFile(nextFile);
    setFeedback(undefined);
  }

  function selectForDeletion(item: PersonalFile) {
    setDeleteError(false);
    setSelected(item);
  }

  function cancelDeletion() {
    if (busy !== "delete") setSelected(undefined);
  }

  async function upload(resetInput: () => void) {
    if (!file || busy) return;
    if (file.size > maxFileBytes) {
      setFeedback({ text: m.filesTooLarge(), error: true });
      return;
    }
    setBusy("upload");
    setFeedback(undefined);
    try {
      const response = await fetch(`${filesEndpoint}?${new URLSearchParams({ name: file.name })}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (!response.ok) {
        setFeedback({
          text:
            response.status === 409
              ? m.filesQuotaExceeded()
              : response.status === 413
                ? m.filesTooLarge()
                : response.status === 503
                  ? m.filesStorageUnavailable()
                  : m.filesUploadFailed(),
          error: true,
        });
        if (response.status === 409) await readSpace().catch(() => {});
        return;
      }
      const uploaded: PersonalFile = await response.json();
      setSpace(
        (current) =>
          current && {
            items: [uploaded, ...current.items],
            quota: current.quota && {
              ...current.quota,
              usedBytes: current.quota.usedBytes + uploaded.size,
            },
          },
      );
      resetInput();
      setFile(null);
      setFeedback({ text: m.filesUploaded() });
      await readSpace().catch(() => {});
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
      setSpace(
        (current) =>
          current && {
            items: current.items.filter(({ id }) => id !== selected.id),
            quota: current.quota && {
              ...current.quota,
              usedBytes: Math.max(0, current.quota.usedBytes - selected.size),
            },
          },
      );
      setSelected(undefined);
      setFeedback({ text: m.filesDeleted() });
      await readSpace().catch(() => {});
    } catch {
      setDeleteError(true);
    } finally {
      setBusy(null);
    }
  }

  return {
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
  };
}
