import { m } from "@kipivo/i18n/messages";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { getStatusPageUrl, kipivoStatusFeed, kipivoStatusPage } from "@/env";
import { useLocale } from "@/store/locale";

const indicators = {
  operational: { dot: "bg-emerald-600 dark:bg-emerald-400", label: m.homeStatusOperational },
  degraded: { dot: "bg-amber-600 dark:bg-amber-400", label: m.homeStatusDegraded },
  downtime: { dot: "bg-destructive", label: m.homeStatusDowntime },
  maintenance: { dot: "bg-blue-600 dark:bg-blue-400", label: m.homeStatusMaintenance },
  unknown: { dot: "bg-muted-foreground", label: m.systemStatus },
};

type Status = keyof typeof indicators;

function isStatus(value: unknown): value is Status {
  return typeof value === "string" && Object.hasOwn(indicators, value);
}

export function FooterStatusLink({ className }: { className: string }) {
  const { origin } = useRouter();
  const href = getStatusPageUrl(origin);
  const { locale } = useLocale();
  const link = useRef<HTMLAnchorElement>(null);
  const [status, setStatus] = useState<Status>("unknown");

  useEffect(() => {
    if (href !== kipivoStatusPage || !link.current) return;
    const controller = new AbortController();
    let nearFooter = false;
    let pending = false;

    async function refresh() {
      if (!nearFooter || document.hidden || pending) return;
      pending = true;
      try {
        const response = await fetch(kipivoStatusFeed, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        const state = response.ok
          ? (await response.json())?.data?.attributes?.aggregate_state
          : null;
        if (!controller.signal.aborted) setStatus(isStatus(state) ? state : "unknown");
      } catch {
        if (!controller.signal.aborted) setStatus("unknown");
      } finally {
        pending = false;
      }
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        nearFooter = entry.isIntersecting;
        if (nearFooter) void refresh();
      },
      { rootMargin: "120px" },
    );
    observer.observe(link.current);
    const timer = window.setInterval(refresh, 180_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      observer.disconnect();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [href]);

  if (!href) return null;
  const { dot, label } = indicators[status];
  return (
    <a href={href} ref={link} className={className}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      {label({}, { locale })}
    </a>
  );
}
