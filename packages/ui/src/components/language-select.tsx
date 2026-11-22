import { Select as SelectPrimitive } from "@base-ui/react/select";
import { LanguagesIcon } from "@kipivo/icons";
import { languageNames } from "@kipivo/i18n/languages";
import { m } from "@kipivo/i18n/messages";
import { locales, type Locale } from "@kipivo/i18n/runtime";
import { Button } from "./button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectValue } from "./select";

/** A saved choice, or `auto` to follow the browser. */
export type LanguagePreference = Locale | "auto";

/**
 * The icon-only language menu shared by Web and Docs. Apps own persistence and
 * navigation; this component only renders the choice and reports the selection.
 * Pass `allowAuto={false}` when the app always has a concrete language.
 */
export function LanguageSelect({
  value,
  locale,
  onSelect,
  allowAuto = true,
}: {
  value: LanguagePreference;
  /** The locale currently rendered, used for the labels and the `lang` attribute. */
  locale: Locale;
  onSelect: (next: LanguagePreference) => void;
  allowAuto?: boolean;
}) {
  return (
    <Select<LanguagePreference>
      value={value}
      onValueChange={(next) => {
        if (next === null || next === value) return;
        onSelect(next);
      }}
    >
      <SelectPrimitive.Trigger
        aria-label={m.languageLabel({}, { locale })}
        render={
          <Button
            variant="outline"
            size="icon"
            className="size-[calc(2.25rem+2px)] rounded-full pointer-coarse:size-[calc(3rem+2px)]"
          />
        }
      >
        <LanguagesIcon aria-hidden="true" strokeWidth={2} className="text-muted-foreground" />
        {/* The chosen language stays available to assistive tech without taking space. */}
        <SelectValue className="sr-only">
          <span className="sr-only" lang={value === "auto" ? locale : value}>
            {value === "auto" ? m.languageAuto({}, { locale }) : languageNames[value]}
          </span>
        </SelectValue>
      </SelectPrimitive.Trigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
          {allowAuto && <SelectItem value="auto">{m.languageAuto({}, { locale })}</SelectItem>}
          {locales.map((code) => (
            <SelectItem key={code} value={code} lang={code}>
              {languageNames[code]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
