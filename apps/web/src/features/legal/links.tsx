import { m } from "@kipivo/i18n/messages";
import { baseLocale } from "@kipivo/i18n/runtime";
import { cn } from "@kipivo/ui/lib/utils";
import { useRouteContext } from "@tanstack/react-router";
import { useLocale } from "@/features/i18n/locale";

const linkClass =
  "control-focus inline-flex min-h-8 items-center rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline pointer-coarse:min-h-11";

export function PolicyLinks({ className }: { className?: string }) {
  const { terms, privacy } = useRouteContext({
    from: "__root__",
    select: (ctx) => ctx.policyLinks,
  });
  const locale = useLocale();
  const options = { locale };
  const docs = locale === baseLocale ? "/docs" : `/docs/${locale}`;

  return (
    <nav aria-label={m.policyNavigation({}, options)}>
      <ul
        className={cn(
          "flex flex-wrap items-center gap-x-4 text-xs font-medium text-muted-foreground",
          className,
        )}
      >
        <li>
          <a href={terms ?? `${docs}/terms`} className={linkClass}>
            {m.policyTerms({}, options)}
          </a>
        </li>
        <li>
          <a href={privacy ?? `${docs}/privacy`} className={linkClass}>
            {m.policyPrivacy({}, options)}
          </a>
        </li>
      </ul>
    </nav>
  );
}
