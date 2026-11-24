import { CloseIcon, PlusIcon } from "@kipivo/ui/icons";
import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";

export function QuickAdd({
  children,
  laneLabel,
  locale,
  disabled,
  add,
}: {
  children: ReactNode;
  laneLabel: string;
  locale: Locale;
  disabled: boolean;
  add: (id: string, title: string) => boolean | Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const id = useRef<string>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const options = { locale };
  const toggleLabel = (open ? m.workbenchCancelQuickAdd : m.workbenchOpenQuickAdd)(
    { lane: laneLabel },
    options,
  );
  const ToggleIcon = open ? CloseIcon : PlusIcon;

  useLayoutEffect(() => {
    if (open) input.current?.focus();
    else if (restoreFocus.current) {
      trigger.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }
  }, [open]);

  function close() {
    restoreFocus.current = true;
    setOpen(false);
    setTitle("");
    id.current = undefined;
  }

  return (
    <>
      <header className="flex min-h-10 items-center gap-2 py-1 pr-0.5 pl-1 workspace-compact:py-0.5">
        {children}
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          size="icon-sm"
          className="ml-auto text-muted-foreground workspace-compact:size-11"
          disabled={disabled || pending}
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <ToggleIcon aria-hidden="true" />
        </Button>
      </header>
      {open && (
        <form
          className="mt-auto grid min-w-0 gap-2 pt-1"
          aria-busy={pending}
          onSubmit={async (event) => {
            event.preventDefault();
            if (disabled || pending || !title.trim()) return;
            setPending(true);
            id.current ??= crypto.randomUUID();
            const saved = await add(id.current, title.trim());
            setPending(false);
            if (saved) close();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing && !pending) {
              event.preventDefault();
              close();
            }
          }}
        >
          <Input
            ref={input}
            aria-label={m.workbenchTaskTitle({}, options)}
            placeholder={m.workbenchTaskTitle({}, options)}
            maxLength={140}
            required
            disabled={pending}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" type="submit" disabled={disabled || pending || !title.trim()}>
              {m.workbenchAddTask({}, options)}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={close}>
              {m.actionCancel({}, options)}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
