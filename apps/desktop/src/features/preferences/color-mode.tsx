import { m } from "@kipivo/i18n/messages";
import { FieldContent, FieldDescription, FieldTitle } from "@kipivo/ui/components/field";
import { useTheme } from "@kipivo/ui/components/theme-provider";
import { CheckIcon } from "@kipivo/ui/icons";
import { cn } from "@kipivo/ui/lib/utils";
import { useId } from "react";
import { useLocale } from "./locale";

const modes = [
  { value: "system", label: m.themeSystem },
  { value: "light", label: m.themeLight },
  { value: "dark", label: m.themeDark },
] as const;

function WindowPreview({ dark = false, split = false }: { dark?: boolean; split?: boolean }) {
  return (
    <span
      className={cn(
        "absolute inset-0 grid bg-[Canvas] p-1.5 text-[CanvasText]",
        dark ? "scheme-dark" : "scheme-light",
        split && "[clip-path:inset(0_0_0_50%)]",
      )}
    >
      <span className="grid grid-cols-[26%_1fr] overflow-hidden rounded-[3px] border border-current/20 shadow-sm">
        <span className="flex flex-col gap-1 border-e border-current/10 bg-current/7 px-[3px] pt-1">
          <span className="size-1 rounded-full bg-primary" />
          <span className="h-0.5 rounded-full bg-current/25" />
          <span className="h-0.5 w-2/3 rounded-full bg-current/20" />
        </span>
        <span className="flex flex-col gap-[3px] bg-current/2 p-1">
          <span className="h-0.5 w-3/5 rounded-full bg-current/65" />
          <span className="mt-0.5 h-1 rounded-[1px] bg-current/12" />
          <span className="h-1 w-4/5 rounded-[1px] bg-current/12" />
          <span className="mt-auto h-0.5 w-1/2 rounded-full bg-primary" />
        </span>
      </span>
    </span>
  );
}

export function ColorModeField() {
  const { locale } = useLocale();
  const { theme, selectTheme } = useTheme();
  const id = useId();

  return (
    <div className="@container/mode">
      <div className="flex flex-col items-start gap-3 @min-[26rem]/mode:flex-row @min-[26rem]/mode:items-center @min-[26rem]/mode:justify-between">
        <FieldContent>
          <FieldTitle id={id}>{m.desktopColorMode({}, { locale })}</FieldTitle>
          <FieldDescription id={`${id}-hint`}>
            {m.desktopColorModeHint({}, { locale })}
          </FieldDescription>
        </FieldContent>
        <fieldset
          aria-labelledby={id}
          aria-describedby={`${id}-hint`}
          disabled={theme === undefined}
          className="grid shrink-0 grid-cols-3 gap-2 disabled:opacity-50"
        >
          {modes.map(({ value, label }) => (
            <label
              key={value}
              className="group relative flex w-[4.25rem] flex-col items-center gap-1.5"
            >
              <input
                type="radio"
                name={id}
                value={value}
                checked={theme === value}
                onChange={(event) => selectTheme(value, event.currentTarget, event.nativeEvent)}
                className="peer absolute inset-0 z-1 size-full cursor-pointer opacity-0"
              />
              <span
                aria-hidden="true"
                className="relative block aspect-[4/3] w-full overflow-hidden rounded-md border border-input/60 group-hover:border-input peer-checked:border-primary peer-checked:ring-1 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ring"
              >
                <WindowPreview dark={value === "dark"} />
                {value === "system" && <WindowPreview dark split />}
                {theme === value && (
                  <span className="absolute end-0.5 bottom-0.5 grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground">
                    <CheckIcon className="size-2.5" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="text-xs text-muted-foreground peer-checked:font-medium peer-checked:text-foreground">
                {label({}, { locale })}
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}
