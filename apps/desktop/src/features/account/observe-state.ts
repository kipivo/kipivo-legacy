import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";

export function observeAccountState<T>({
  read,
  subscribeToMain,
  onValue,
  onError,
}: {
  read: () => Promise<T>;
  subscribeToMain: (window: Window, publish: (value: T) => void) => Promise<UnlistenFn>[];
  onValue: (value: T) => void;
  onError: (cause: unknown) => void;
}) {
  const appWindow = getCurrentWindow();
  let active = true;
  let receivedChange = false;
  function publish(value: T) {
    if (!active) return;
    receivedChange = true;
    onValue(value);
  }
  // Subscribe before reading so a save from the other window wins over an older snapshot.
  const listeners = Promise.allSettled(
    appWindow.label === "main" ? subscribeToMain(appWindow, publish) : [],
  );
  void listeners.then(async () => {
    if (!active || receivedChange) return;
    try {
      const value = await read();
      if (active && !receivedChange) onValue(value);
    } catch (cause) {
      if (active && !receivedChange) onError(cause);
    }
  });
  return () => {
    active = false;
    void listeners.then((results) => {
      for (const result of results) {
        if (result.status === "fulfilled") result.value();
      }
    });
  };
}
