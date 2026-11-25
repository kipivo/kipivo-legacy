import { createBoardStore } from "./store";

export function createBrowserBoard(scope: string) {
  // Accessing localStorage itself can throw if it is blocked.
  return createBoardStore(
    scope,
    () => localStorage,
    () => crypto.randomUUID(),
  );
}

export function downloadBackup(raw: string | null) {
  const url = URL.createObjectURL(new Blob([raw ?? "[]"], { type: "application/json" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = "kipivo-board-backup.json";
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function subscribeToBoard(key: string, load: () => void) {
  function sync(event: StorageEvent) {
    if (event.key === null || event.key === key) load();
  }
  window.addEventListener("storage", sync);
  return () => window.removeEventListener("storage", sync);
}
