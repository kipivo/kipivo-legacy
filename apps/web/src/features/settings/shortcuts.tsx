import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { ShortcutGroup, ShortcutKey } from "@kipivo/ui/blocks/shortcut-group";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { CloseIcon, PlusIcon, SearchIcon } from "@kipivo/ui/icons";
import { formatForDisplay, isModifierKey } from "@tanstack/hotkeys";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import {
  commands,
  findShortcuts,
  recordShortcut,
  usesDefaultShortcuts,
  type ShortcutAction,
} from "@/features/workspace/shortcuts";
import { useLocale } from "@/store/locale";
import { useWorkspaceShortcuts, type ShortcutChangeError } from "@/store/shortcuts";

type ShortcutPreferences = ReturnType<typeof useWorkspaceShortcuts>;
type RecorderError = ShortcutChangeError | { reason: "invalid" };

const errorMessages = {
  invalid: m.shortcutInvalid,
  duplicate: m.shortcutDuplicate,
  signIn: m.shortcutSignInRequired,
  storage: m.shortcutSaveFailed,
};

function recorderErrorMessage(error: RecorderError, locale: Locale) {
  if (error.reason === "conflict") {
    const action = commands[error.action].label({}, { locale });
    return m.shortcutConflict({ action }, { locale });
  }
  return errorMessages[error.reason]({}, { locale });
}

function ShortcutEditor({
  action,
  label,
  locale,
  preferences,
}: {
  action: ShortcutAction;
  label: string;
  locale: Locale;
  preferences: ShortcutPreferences;
}) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<RecorderError>();
  const addButton = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const addLabel = m.shortcutAdd({ action: label }, { locale });
  const keys = preferences.bindings[action];
  const changed = !usesDefaultShortcuts(action, keys);

  function record(event: KeyboardEvent<HTMLButtonElement>) {
    if (!recording || event.key === "Tab") return;
    // Match existing bindings before preventDefault marks the key as consumed.
    const chord = recordShortcut(event.nativeEvent, action, preferences.bindings);
    event.preventDefault();
    event.stopPropagation();
    if (
      event.repeat ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      isModifierKey(event.key)
    )
      return;
    if (
      event.key === "Escape" &&
      !(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    ) {
      setError(undefined);
      setRecording(false);
      return;
    }
    if (!chord) {
      setError({ reason: "invalid" });
      return;
    }
    const problem = preferences.change(action, "add", chord);
    setError(problem);
    if (!problem) setRecording(false);
  }

  return (
    <div className="flex flex-col items-start gap-1 @min-[24rem]/shortcut-row:items-end">
      <div className="flex flex-wrap items-center gap-1 @min-[24rem]/shortcut-row:justify-end">
        {keys.map((key) => {
          const removeLabel = m.shortcutRemove(
            { shortcut: formatForDisplay(key), action: label },
            { locale },
          );
          return (
            <span key={key} className="inline-flex items-center gap-0.5">
              <ShortcutKey shortcut={key} />
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="text-muted-foreground"
                aria-label={removeLabel}
                title={removeLabel}
                onClick={() => {
                  setError(preferences.change(action, "remove", key));
                  addButton.current?.focus();
                }}
              >
                <CloseIcon aria-hidden="true" className="size-3" />
              </Button>
            </span>
          );
        })}
        {!keys.length && !recording && (
          <span className="text-xs text-muted-foreground">
            {m.shortcutUnassigned({}, { locale })}
          </span>
        )}
        <Button
          type="button"
          ref={addButton}
          size={recording ? "sm" : "icon-xs"}
          variant={recording ? "outline" : "ghost"}
          aria-label={addLabel}
          title={addLabel}
          aria-pressed={recording}
          aria-describedby={recording ? hintId : undefined}
          data-shortcut-recorder={recording || undefined}
          onClick={(event) => {
            event.currentTarget.focus();
            setError(undefined);
            setRecording(!recording);
          }}
          onBlur={() => {
            if (recording) {
              setRecording(false);
              setError(undefined);
            }
          }}
          onKeyDown={record}
        >
          {recording ? m.shortcutPressKeys({}, { locale }) : <PlusIcon aria-hidden="true" />}
        </Button>
        {changed && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground"
            aria-label={m.shortcutRestoreDefaults({ action: label }, { locale })}
            onClick={() => {
              setError(preferences.change(action, "reset"));
              addButton.current?.focus();
            }}
          >
            {m.shortcutReset({}, { locale })}
          </Button>
        )}
      </div>
      {recording && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {m.shortcutCancelHint({}, { locale })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {recorderErrorMessage(error, locale)}
        </p>
      )}
    </div>
  );
}

export function ShortcutSettings() {
  const { locale } = useLocale();
  const preferences = useWorkspaceShortcuts();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const groups = findShortcuts(query, preferences.bindings, locale);
  const searchLabel = m.shortcutSearch({}, { locale });

  function clear() {
    setQuery("");
    search.current?.focus();
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="sticky top-0 z-1 bg-card pb-4">
        <div className="flex items-center gap-2 rounded-lg border border-input bg-muted/40 px-3 focus-within:border-ring">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none size-4 shrink-0 text-muted-foreground"
          />
          <Input
            ref={search}
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            className="h-9 flex-1 rounded-sm border-0 bg-transparent px-0 dark:bg-transparent [&::-webkit-search-cancel-button]:appearance-none"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                clear();
              }
            }}
          />
          {query && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="-me-1 shrink-0"
              aria-label={m.workbenchClearSearch({}, { locale })}
              onClick={clear}
            >
              <CloseIcon aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-5">
        {groups.map(({ id, title, actions }) => (
          <ShortcutGroup
            key={id}
            title={title}
            shortcuts={actions.map((action) => ({
              ...action,
              controls: (
                <ShortcutEditor
                  action={action.id}
                  label={action.label}
                  locale={locale}
                  preferences={preferences}
                />
              ),
            }))}
          />
        ))}
      </div>
      {groups.length ? (
        <p className="mt-5 text-xs text-muted-foreground">
          {m.shortcutStorageHint({}, { locale })}
        </p>
      ) : (
        <p role="status" className="py-6 text-center text-sm text-muted-foreground">
          {m.shortcutNoMatches({}, { locale })}
        </p>
      )}
    </div>
  );
}
