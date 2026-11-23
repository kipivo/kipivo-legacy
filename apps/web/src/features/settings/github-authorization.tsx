import { useEffect, useState } from "react";
import { m } from "@kipivo/i18n/messages";
import { authRequest } from "@/features/account/auth-client";

export function GitHubAuthorizationNotice() {
  const [needsReauthorization, setNeedsReauthorization] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void authRequest("/github-authorization", { signal: abort.signal })
      .then((response) => response.json())
      .then((result) => {
        if (!abort.signal.aborted) setNeedsReauthorization(result?.needsReauthorization === true);
      })
      .catch(() => undefined);
    return () => abort.abort();
  }, []);

  if (!needsReauthorization) return null;
  return (
    <div role="status" className="shrink-0 border-b bg-muted/35 px-4 py-3 text-sm sm:px-6">
      <p className="font-medium">{m.githubReauthorizationTitle()}</p>
      <p className="text-muted-foreground">{m.githubReauthorizationDescription()}</p>
    </div>
  );
}
