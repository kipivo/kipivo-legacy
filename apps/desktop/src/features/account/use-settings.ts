import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { observeAccountState } from "./observe-state";
import type { DesktopAccount } from "./use-session";

export type MenuLabel = "name" | "email";
type Preferences = { menuLabel: MenuLabel };
type AccountChange = (account: DesktopAccount | null) => void;
type AccountSettings = {
  menuLabel: MenuLabel | null;
  preferencesError: boolean;
  retryPreferences: () => void;
  saveName: (name: string) => Promise<void>;
  saveMenuLabel: (value: MenuLabel) => Promise<void>;
};

function createAccountSettings(onAccountChange: AccountChange) {
  let stopObserving: (() => void) | undefined;

  function handleSaveError(cause: unknown): never {
    if (stopObserving && cause === "sessionMissing") onAccountChange(null);
    throw cause;
  }

  const store = createStore<AccountSettings>((set) => ({
    menuLabel: null,
    preferencesError: false,
    retryPreferences() {
      stopObserving?.();
      set({ preferencesError: false });
      stopObserving = observeAccountState<Preferences>({
        read: () => invoke("auth_get_preferences"),
        subscribeToMain: (appWindow, publish) => [
          appWindow.listen<Preferences>("desktop-preferences-changed", ({ payload }) =>
            publish(payload),
          ),
        ],
        onValue: ({ menuLabel }) => set({ menuLabel, preferencesError: false }),
        onError(cause) {
          if (cause === "sessionMissing") onAccountChange(null);
          else set({ preferencesError: true });
        },
      });
    },
    async saveName(name) {
      const account = await invoke<DesktopAccount>("auth_update_profile", { name }).catch(
        handleSaveError,
      );
      if (stopObserving) onAccountChange(account);
    },
    async saveMenuLabel(value) {
      const preferences = await invoke<Preferences>("auth_update_preferences", {
        menuLabel: value,
      }).catch(handleSaveError);
      if (stopObserving) set({ menuLabel: preferences.menuLabel, preferencesError: false });
    },
  }));

  function connect() {
    store.getState().retryPreferences();
    return () => {
      stopObserving?.();
      stopObserving = undefined;
    };
  }
  return { store, connect };
}

export function useAccountSettings(onAccountChange: AccountChange) {
  const settings = useMemo(() => createAccountSettings(onAccountChange), [onAccountChange]);
  useEffect(settings.connect, [settings]);
  return useStore(settings.store);
}
