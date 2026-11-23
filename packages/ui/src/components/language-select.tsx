import { Select as SelectPrimitive } from "@base-ui/react/select";
import { LanguagesIcon } from "@kipivo/icons";
import { languageNames } from "@kipivo/i18n/languages";
import { m } from "@kipivo/i18n/messages";
import { locales, type Locale } from "@kipivo/i18n/runtime";
import { Button } from "./button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectValue } from "./select";

/**
 * The icon-only language menu shared by Web and Docs. Apps own persistence and
 * navigation; this component only renders the choice and reports the selection.
 */
export function LanguageSelect({
  locale,
  onSelect,
}: {
  locale: Locale;
  onSelect: (next: Locale) => void;
}) {
  return (
    <Select<Locale>
      value={locale}
      onValueChange={(next) => {
        if (next === null || next === locale) return;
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
          <span className="sr-only" lang={locale}>
            {languageNames[locale]}
          </span>
        </SelectValue>
      </SelectPrimitive.Trigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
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
