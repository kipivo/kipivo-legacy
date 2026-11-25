import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SidebarState {
  collapsed: boolean;
  toggle: () => void;
}

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      collapsed: false,
      toggle: () => set((state) => ({ collapsed: !state.collapsed })),
    }),
    {
      name: "kipivo-sidebar",
      partialize: ({ collapsed }) => ({ collapsed }),
      merge: (persisted, state) => ({
        ...state,
        collapsed: (persisted as Partial<SidebarState> | undefined)?.collapsed === true,
      }),
    },
  ),
);
