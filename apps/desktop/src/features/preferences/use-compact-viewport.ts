import { useCallback, useSyncExternalStore } from "react";

const breakpoints = { md: "(width < 48rem)", lg: "(width < 64rem)" };

export function useCompactViewport(breakpoint: keyof typeof breakpoints = "lg") {
  const query = breakpoints[breakpoint];
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
