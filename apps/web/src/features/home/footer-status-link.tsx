import { m } from "@kipivo/i18n/messages";
import { site } from "@kipivo/shared/site";
import { useRouter } from "@tanstack/react-router";
import { env } from "@/env";

const officialHostname = new URL(site.origin).hostname;
const configuredStatusPageUrl = readStatusPageUrl(env.VITE_STATUS_URL);

function readStatusPageUrl(value: string | undefined) {
  const href = value?.trim();
  if (!href || !/^https?:\/\//i.test(href)) return undefined;

  try {
    const url = new URL(href);
    return url.username || url.password ? undefined : url.href;
  } catch {
    return undefined;
  }
}

export function FooterStatusLink({ className }: { className: string }) {
  const { origin } = useRouter();
  const href =
    configuredStatusPageUrl ??
    (new URL(origin).hostname === officialHostname ? "https://status.kipivo.com/" : undefined);
  if (!href) return null;

  return (
    <li>
      <a href={href} className={className}>
        {m.systemStatus()}
      </a>
    </li>
  );
}
