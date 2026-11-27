import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@kipivo/ui/components/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kipivo/ui/components/tooltip";
import { CloseIcon, SearchIcon } from "@kipivo/ui/icons";
import {
  ariaShortcut,
  matchesShortcut,
  useWindowShortcut,
} from "@kipivo/ui/lib/use-window-shortcut";
import { useRef, useState, type ReactNode } from "react";
import { bindings } from "./bindings";
import { getSettingsMenu, type SettingItem, type SettingsSection } from "./menu";
import { useCompactViewport } from "./use-compact-viewport";
import { isMacDesktop } from "./window";

export function SettingsNavigation({
  locale,
  children,
}: {
  locale: Locale;
  children: (items: readonly SettingItem[]) => ReactNode;
}) {
  const options = { locale };
  const overlay = isMacDesktop();
  const compact = useCompactViewport("md");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SettingsSection>("account");
  const search = useRef<HTMLInputElement>(null);
  const matches = getSettingsMenu(locale, query);
  const active = matches.find(({ id }) => id === selected) ?? matches[0];
  const searchLabel = m.desktopSettingsSearch({}, options);
  const clearLabel = m.desktopSettingsClearSearch({}, options);

  useWindowShortcut(bindings.searchSettings, () => {
    search.current?.focus();
    search.current?.select();
  });

  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }

  return (
    <Tabs
      value={active?.id ?? null}
      onValueChange={(id, details) => {
        if (details.reason === "none") setSelected(id);
      }}
      orientation="vertical"
      onKeyDown={(event) => {
        if (query && matchesShortcut(event.nativeEvent, bindings.clearSearch)) {
          event.preventDefault();
          event.stopPropagation();
          clearSearch();
        }
      }}
      className="grid h-full grid-cols-[3.5rem_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 md:grid-cols-[clamp(11rem,26vw,13rem)_minmax(0,1fr)]"
    >
      <div
        data-tauri-drag-region={overlay ? true : undefined}
        className="col-start-2 row-start-1 px-4 pt-4 in-data-[desktop-titlebar=overlay]:pt-11 in-data-[desktop-fullscreen=true]:pt-4 md:col-start-1 md:border-e md:bg-muted/45 md:px-3"
      >
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={search}
            type="search"
            aria-label={searchLabel}
            aria-keyshortcuts={ariaShortcut(bindings.searchSettings)}
            placeholder={searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={`h-8 bg-background ps-8 [&::-webkit-search-cancel-button]:appearance-none ${query ? "pe-8" : "pe-2"}`}
          />
          {query && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={clearLabel}
              title={clearLabel}
              onClick={clearSearch}
              className="absolute inset-y-0 end-1 my-auto text-muted-foreground"
            >
              <CloseIcon aria-hidden="true" />
            </Button>
          )}
        </div>
        <span role="status" className="sr-only">
          {query.trim() && matches.length > 0
            ? m.desktopSettingsSearchCount({ count: matches.length }, options)
            : null}
        </span>
      </div>
      <div className="col-start-1 row-span-2 row-start-1 overflow-y-auto border-e bg-muted/45 p-2 pt-4 max-md:in-data-[desktop-titlebar=overlay]:pt-11 max-md:in-data-[desktop-fullscreen=true]:pt-4 md:row-span-1 md:row-start-2 md:p-3">
        {matches.length > 0 && (
          <TabsList
            activateOnFocus
            aria-label={m.desktopSettingsSections({}, options)}
            className="w-full gap-1 bg-transparent p-0"
          >
            {matches.map(({ id, label, icon: Icon }) => (
              <Tooltip key={id} disabled={!compact || Boolean(query)}>
                <TabsTrigger
                  render={<TooltipTrigger />}
                  value={id}
                  onClick={() => setSelected(id)}
                  className="h-9 flex-none gap-2 px-0 pointer-coarse:min-h-11 group-data-vertical/tabs:justify-center md:px-2.5 md:group-data-vertical/tabs:justify-start data-active:border-border"
                >
                  <Icon aria-hidden="true" />
                  <span className="max-md:sr-only md:truncate">{label}</span>
                </TabsTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  {label}
                </TooltipContent>
              </Tooltip>
            ))}
          </TabsList>
        )}
      </div>
      <div className="col-start-2 row-start-2 flex min-h-0 min-w-0 flex-col md:row-span-2 md:row-start-1">
        <header
          data-tauri-drag-region={overlay ? "deep" : undefined}
          className="shrink-0 px-5 pt-4 pb-2 select-none md:px-7 md:pt-5"
        >
          <h1 className="mx-auto w-full max-w-3xl font-heading text-[1.375rem] leading-tight font-semibold tracking-tight">
            {active?.label ?? m.desktopPersonalSettings({}, options)}
          </h1>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-6 md:px-7 md:pt-5">
          <div className="mx-auto w-full max-w-3xl">
            {!active && (
              <p role="status" className="py-2 text-sm text-muted-foreground">
                {m.desktopSettingsNoMatches({}, options)}
              </p>
            )}
            {children(active?.items ?? [])}
          </div>
        </div>
      </div>
    </Tabs>
  );
}
