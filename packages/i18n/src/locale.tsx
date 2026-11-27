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
  useLocale: () => LocaleState<L>;
}

interface LocaleState<L extends string> {
  /** The locale this tree renders in. */
  readonly locale: L;
  /** Change the locale without a reload; the app owns persistence. */
  readonly setLocale: (locale: L) => void;
}

export function createLocale<L extends string>(runtime: LocaleRuntime<L>): LocaleController<L> {
  const LocaleContext = createContext<StoreApi<LocaleState<L>> | null>(null);

  function useLocale() {
    const store = useContext(LocaleContext);
    if (store === null) throw new Error("LocaleProvider is required");
    return useStore(store);
  }

  function LocaleProvider({ children, initialLocale }: LocaleProviderProps<L>) {
    // Each rendered tree starts from its own request or desktop window preference.
    const [store] = useState(() =>
      createStore<LocaleState<L>>((set, get) => ({
        locale: initialLocale ?? runtime.getLocale(),
        setLocale(locale) {
          runtime.setLocale(locale, { reload: false });
          if (get().locale !== locale) set({ locale });
        },
      })),
    );
    return <LocaleContext.Provider value={store}>{children}</LocaleContext.Provider>;
  }

  return { LocaleProvider, useLocale };
}
