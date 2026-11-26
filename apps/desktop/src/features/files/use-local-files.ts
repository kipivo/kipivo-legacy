import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";

export interface LocalFileRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storedName: string;
  createdAt: string;
}

const MAX_LOCAL_FILE_BYTES = 25 * 1024 * 1024;

function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function messageOf(error: unknown, fallback: string) {
  if (typeof error === "string" && error.trim()) return error;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export function useLocalFiles() {
  const [files, setFiles] = useState<LocalFileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await invoke<LocalFileRecord[]>("list_local_files");
      setFiles(next);
      setError(null);
    } catch (cause) {
      setError(messageOf(cause, "Could not load local files."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importFiles = useCallback(async (selected: FileList | File[]) => {
    const items = Array.from(selected);
    if (!items.length) return;
    if (!isTauriRuntime()) {
      setError("Local file import is only available inside the Kipivo desktop app.");
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const added: LocalFileRecord[] = [];
      for (const file of items) {
        if (file.size > MAX_LOCAL_FILE_BYTES) {
          throw new Error(`"${file.name}" exceeds the 25 MiB local import limit.`);
        }
        const buffer = await file.arrayBuffer();
        const record = await invoke<LocalFileRecord>("import_local_file", {
          input: {
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64: bytesToBase64(new Uint8Array(buffer)),
          },
        });
        added.push(record);
      }
      setFiles((current) => [...added.reverse(), ...current]);
    } catch (cause) {
      setError(messageOf(cause, "Could not import local file."));
    } finally {
      setImporting(false);
    }
  }, []);

  const deleteFile = useCallback(async (id: string) => {
    if (!isTauriRuntime()) return;
    setDeletingId(id);
    setError(null);
    try {
      const removed = await invoke<boolean>("delete_local_file", { id });
      if (removed) {
        setFiles((current) => current.filter((item) => item.id !== id));
      }
    } catch (cause) {
      setError(messageOf(cause, "Could not delete local file."));
    } finally {
      setDeletingId(null);
    }
  }, []);

  return {
    files,
    loading,
    importing,
    deletingId,
    error,
    importFiles,
    deleteFile,
    refresh,
  };
}
