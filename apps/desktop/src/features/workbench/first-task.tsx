import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { useRef, useState, type SubmitEvent } from "react";

export function FirstTaskForm({
  locale,
  onAdd,
}: {
  locale: Locale;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const options = { locale };
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const composing = useRef(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (composing.current || saving || !trimmed) return;
    setSaving(true);
    try {
      await onAdd(trimmed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      aria-labelledby="first-task-title"
      className="flex w-full max-w-md items-center gap-2"
      onSubmit={submit}
    >
      <Input
        aria-label={m.workbenchTaskTitle({}, options)}
        placeholder={m.workbenchTitlePlaceholder({}, options)}
        maxLength={140}
        value={title}
        required
        readOnly={saving}
        onChange={(event) => setTitle(event.target.value)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        className="h-10 border-on-plate/40 bg-plate text-on-plate placeholder:text-on-plate/70 focus-visible:outline-on-plate dark:bg-plate"
      />
      <Button
        type="submit"
        disabled={!title.trim() || saving}
        className="h-10 bg-on-plate px-3.5 text-plate hover:bg-on-plate/90 focus-visible:outline-on-plate"
      >
        {m.workbenchAddTask({}, options)}
      </Button>
    </form>
  );
}
