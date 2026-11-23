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
    <div role="status" className="py-4 text-sm">
      <p className="font-medium">{m.githubReauthorizationTitle()}</p>
      <p className="text-muted-foreground">{m.githubReauthorizationDescription()}</p>
    </div>
  );
}
