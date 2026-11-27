import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import { Label } from "@kipivo/ui/components/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { useId, useState, type SubmitEvent } from "react";
import type { MenuLabel } from "../account/use-settings";
import { useLocale } from "./locale";

type SaveState = "idle" | "saving" | "saved" | "failed";

function SaveFeedback({ state }: { state: SaveState }) {
  const { locale } = useLocale();
  const options = { locale };
  if (state === "idle") return null;
  if (state === "failed") {
    return (
      <p role="alert" className="text-xs text-destructive">
        {m.desktopSettingsSaveFailed({}, options)}
      </p>
    );
  }
  return (
    <p role="status" className="text-xs text-muted-foreground">
      {(state === "saving" ? m.desktopSettingsSaving : m.desktopSettingsSaved)({}, options)}
    </p>
  );
}

export function DisplayNameField({
  name,
  onSave,
}: {
  name: string;
  onSave: (name: string) => Promise<void>;
}) {
  const { locale } = useLocale();
  const options = { locale };
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const value = draft ?? name;
  const trimmed = value.trim();
  const invalid = draft !== null && !trimmed;
  const canSave = trimmed.length > 0 && trimmed !== name && state !== "saving";

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setState("saving");
    try {
      await onSave(trimmed);
      setDraft(null);
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="grid gap-2">
      <Label htmlFor={id}>{m.desktopDisplayName({}, options)}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          name="name"
          autoComplete="name"
          required
          maxLength={128}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          value={value}
          disabled={state === "saving"}
          onChange={(event) => {
            setDraft(event.target.value);
            setState("idle");
          }}
        />
        <Button type="submit" disabled={!canSave}>
          {m.desktopSettingsSave({}, options)}
        </Button>
      </div>
      {invalid && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {m.credentialInvalidName({}, options)}
        </p>
      )}
      <SaveFeedback state={state} />
    </form>
  );
}

type MenuLabelProps = {
  menuLabel: MenuLabel | null;
  preferencesError: boolean;
  onRetryPreferences: () => void;
  onSaveMenuLabel: (value: MenuLabel) => Promise<void>;
};

export function MenuLabelField({
  menuLabel,
  preferencesError,
  onRetryPreferences,
  onSaveMenuLabel,
}: MenuLabelProps) {
  const { locale } = useLocale();
  const options = { locale };
  const id = useId();
  const [pending, setPending] = useState<MenuLabel | null>(null);
  const [state, setState] = useState<SaveState>("idle");

  const items = [
    { value: "name", label: m.credentialName({}, options) },
    { value: "email", label: m.credentialEmail({}, options) },
  ] as const;

  async function save(value: MenuLabel | null) {
    if (!value || value === menuLabel || pending) return;
    setPending(value);
    setState("saving");
    try {
      await onSaveMenuLabel(value);
      setState("saved");
    } catch {
      setState("failed");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="grid gap-2">
      <Field orientation="horizontal" className="gap-5">
        <FieldContent className="min-w-0">
          <FieldLabel htmlFor={menuLabel ? id : undefined}>
            {m.desktopSettingsMenuLabel({}, options)}
          </FieldLabel>
          <FieldDescription id={`${id}-hint`}>
            {m.desktopMenuLabelHint({}, options)}
          </FieldDescription>
        </FieldContent>
        {menuLabel ? (
          <Select<MenuLabel>
            items={items}
            value={pending ?? menuLabel}
            disabled={pending !== null}
            onValueChange={(value) => void save(value)}
          >
            <SelectTrigger
              id={id}
              aria-describedby={`${id}-hint`}
              className="min-w-32 shrink-0 self-center rounded-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              <SelectGroup>
                {items.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : preferencesError ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetryPreferences}>
            {m.desktopAuthRetry({}, options)}
          </Button>
        ) : (
          <p role="status" className="text-xs text-muted-foreground">
            {m.desktopSettingsLoading({}, options)}
          </p>
        )}
      </Field>
      {preferencesError && (
        <p role="alert" className="text-xs text-destructive">
          {m.desktopSettingsLoadFailed({}, options)}
        </p>
      )}
      <SaveFeedback state={state} />
    </div>
  );
}
