import { m } from "@kipivo/i18n/messages";
import { site } from "@kipivo/shared/site";
import { Badge } from "@kipivo/ui/components/badge";
import { ArrowUpRightIcon, PulseIcon } from "@kipivo/ui/icons";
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

export function FooterStatusLink() {
  const { origin } = useRouter();
  const href =
    configuredStatusPageUrl ??
    (new URL(origin).hostname === officialHostname ? "https://status.kipivo.com/" : undefined);
  if (!href) return null;

  return (
    <li>
      <Badge
        render={<a href={href} />}
        className="h-7 gap-2 px-3 transition-colors pointer-coarse:min-h-11 [&>svg:first-child]:size-4!"
      >
        <PulseIcon aria-hidden="true" strokeWidth={1.8} />
        {m.systemStatus()}
        <ArrowUpRightIcon
          aria-hidden="true"
          className="motion-safe:transition-transform motion-safe:group-hover/badge:translate-x-0.5 motion-safe:group-hover/badge:-translate-y-0.5"
        />
      </Badge>
    </li>
  );
}
