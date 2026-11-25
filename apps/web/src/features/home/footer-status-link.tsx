import { m } from "@kipivo/i18n/messages";
import { site } from "@kipivo/shared/site";
import { buttonVariants } from "@kipivo/ui/components/button";
import { ArrowUpRightIcon, PulseIcon } from "@kipivo/ui/icons";
import { cn } from "@kipivo/ui/lib/utils";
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
      <a
        href={href}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "gap-2 rounded-full px-3 text-xs text-foreground",
        )}
      >
        <PulseIcon aria-hidden="true" className="size-4" strokeWidth={1.8} />
        {m.systemStatus()}
        <ArrowUpRightIcon
          aria-hidden="true"
          className="size-3 text-muted-foreground motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5 motion-safe:group-hover/button:-translate-y-0.5"
        />
      </a>
    </li>
  );
}
