import { m } from "@kipivo/i18n/messages";
import { Label } from "@kipivo/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@kipivo/ui/components/native-select";
import { useId } from "react";
import { useWorkbenchPreferences } from "../workbench/use-preferences";
import { useLocale } from "./locale";
import type { SettingItem } from "./menu";

function WorkbenchChoice<T extends string>({
  label,
  hint,
  value,
  choices,
  onChange,
}: {
  label: string;
  hint: string;
  value: T;
  choices: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0">
      <div className="min-w-36 flex-1 space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      </div>
      <NativeSelect
        id={id}
        aria-describedby={`${id}-hint`}
        value={value}
        onChange={(event) => {
          const selected = choices.find((choice) => choice.value === event.currentTarget.value);
          if (selected) onChange(selected.value);
        }}
      >
        {choices.map((choice) => (
          <NativeSelectOption key={choice.value} value={choice.value}>
            {choice.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

export function WorkbenchSettings({ items }: { items: readonly SettingItem[] }) {
  const { locale } = useLocale();
  const options = { locale };
  const { startupPage, setStartupPage, sidebarLayout, setSidebarLayout } =
    useWorkbenchPreferences();

  return (
    <>
      <p className="mb-4 text-xs text-muted-foreground">{m.desktopSettingsDevice({}, options)}</p>
      <div className="divide-y">
        {items.includes("startupPage") && (
          <WorkbenchChoice
            label={m.desktopSettingsStartupPage({}, options)}
            hint={m.desktopSettingsStartupPageHint({}, options)}
            value={startupPage}
            onChange={setStartupPage}
            choices={[
              { value: "overview", label: m.workbenchBoard({}, options) },
              { value: "files", label: m.desktopFilesTitle({}, options) },
            ]}
          />
        )}
        {items.includes("sidebarLayout") && (
          <WorkbenchChoice
            label={m.desktopSettingsSidebarLayout({}, options)}
            hint={m.desktopSettingsSidebarLayoutHint({}, options)}
            value={sidebarLayout}
            onChange={setSidebarLayout}
            choices={[
              { value: "expanded", label: m.desktopSettingsSidebarExpanded({}, options) },
              { value: "collapsed", label: m.desktopSettingsSidebarCollapsed({}, options) },
            ]}
          />
        )}
      </div>
    </>
  );
}
