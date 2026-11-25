import { createContext, useContext, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

export interface LocaleRuntime<L extends string = string> {
  getLocale: () => L;
  /** Update the library's locale store; the app owns persistence. */
  setLocale: (locale: L, options?: { reload?: boolean }) => void;
}

export interface LocaleProviderProps<L extends string = string> {
  children?: ReactNode;
  /** The locale rendered on the server; defaults to the runtime's current locale. */
  initialLocale?: L;
}

export interface LocaleController<L extends string = string> {
  LocaleProvider: (props: LocaleProviderProps<L>) => ReactNode;
  /** The locale this tree renders in. */
  useLocale: () => L;
  /** Change the locale without a reload; the caller persists it. */
  useSetLocale: () => (locale: L) => void;
}

interface LocaleState<L extends string> {
  locale: L;
  change: (locale: L) => void;
}

export function createLocale<L extends string>(runtime: LocaleRuntime<L>): LocaleController<L> {
  const LocaleContext = createContext<StoreApi<LocaleState<L>> | null>(null);

  function useLocaleStore() {
    const store = useContext(LocaleContext);
    if (store === null) throw new Error("LocaleProvider is required");
    return store;
  }

  function LocaleProvider({ children, initialLocale }: LocaleProviderProps<L>) {
    // Each rendered tree starts from its own request or desktop window preference.
    const [store] = useState(() =>
      createStore<LocaleState<L>>((set) => ({
        locale: initialLocale ?? runtime.getLocale(),
        change(locale) {
          runtime.setLocale(locale, { reload: false });
          set({ locale });
        },
      })),
    );
    return <LocaleContext.Provider value={store}>{children}</LocaleContext.Provider>;
  }

  return {
    LocaleProvider,
    useLocale: () => useStore(useLocaleStore(), (state) => state.locale),
    useSetLocale: () => useStore(useLocaleStore(), (state) => state.change),
  };
}
