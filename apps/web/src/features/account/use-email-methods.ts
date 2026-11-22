import { useEffect, useState } from "react";
import { authRequest } from "./auth-client";

export function useEmailMethods() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void authRequest("/email-methods", { signal: abort.signal })
      .then((response) => response.json())
      .then(({ enabled }) => setEnabled(enabled === true))
      .catch(() => {
        if (!abort.signal.aborted) setEnabled(false);
      });
    return () => abort.abort();
  }, []);
  return enabled;
}
