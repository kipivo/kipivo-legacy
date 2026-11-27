import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { CloseIcon, SearchIcon } from "@kipivo/ui/icons";
import { useRef, type ReactNode } from "react";
import type { BoardShortcutMatcher } from "./board";

export function BoardToolbar({
  locale,
  search,
  onSearch,
  matchesShortcut,
  visible,
  total,
  emptyAction,
}: {
  locale: Locale;
  search: string;
  onSearch(value: string): void;
  matchesShortcut?: BoardShortcutMatcher;
  visible: number;
  total: number;
  emptyAction?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const options = { locale };
  const label = m.workbenchSearchTasks({}, options);
  const clearLabel = m.workbenchClearSearch({}, options);
  const count = search.trim()
    ? visible
      ? m.workbenchSearchCount({ visible, total }, options)
      : m.workbenchNoMatches({}, options)
    : m.workbenchTaskCount({ count: total }, options);

  function clear() {
    onSearch("");
    input.current?.focus();
  }

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 workspace-compact:flex-col">
        <h2 id="board-title" className="text-section-title">
          {m.workbenchBoard({}, options)}
        </h2>
        {(total > 0 || search) && (
          <span role="status" className="text-xs text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
      </div>
      {total > 0 || search ? (
        <div className="relative w-52 max-w-full workspace-compact:w-40">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={input}
            type="search"
            value={search}
            aria-label={label}
            placeholder={label}
            className={`ps-8 [&::-webkit-search-cancel-button]:appearance-none ${search ? "pe-9 pointer-coarse:pe-11" : "pe-2"}`}
            onChange={(event) => onSearch(event.currentTarget.value)}
            onKeyDown={(event) => {
              const key = event.nativeEvent;
              if (!search || event.defaultPrevented || key.isComposing || key.keyCode === 229)
                return;
              if (matchesShortcut?.("clearTaskSearch", key) ?? key.key === "Escape") {
                event.preventDefault();
                clear();
              } else if (key.key === "Escape") {
                // Search inputs also implement Escape natively in some browsers.
                event.preventDefault();
              }
            }}
          />
          {search && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={clearLabel}
              title={clearLabel}
              className="absolute inset-y-0 end-0 my-auto text-muted-foreground"
              onClick={clear}
            >
              <CloseIcon aria-hidden="true" className="size-4" />
            </Button>
          )}
        </div>
      ) : (
        emptyAction
      )}
    </div>
  );
}
