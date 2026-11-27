import { languageNames } from "@kipivo/i18n/languages";
import { m } from "@kipivo/i18n/messages";
import { locales, type Locale } from "@kipivo/i18n/runtime";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@kipivo/ui/components/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { useId } from "react";
import { useLocale } from "./locale";

const languages = locales.map((value) => ({ value, label: languageNames[value] }));

export function LanguageField() {
  const { locale, setLocale } = useLocale();
  const id = useId();
  return (
    <Field orientation="horizontal" className="gap-5">
      <FieldContent className="min-w-0">
        <FieldLabel htmlFor={id}>{m.languageLabel({}, { locale })}</FieldLabel>
        <FieldDescription id={`${id}-hint`}>
          {m.desktopLanguageHint({}, { locale })}
        </FieldDescription>
      </FieldContent>
      <Select<Locale>
        value={locale}
        items={languages}
        onValueChange={(value) => {
          if (value !== null && value !== locale) setLocale(value);
        }}
      >
        <SelectTrigger
          id={id}
          aria-describedby={`${id}-hint`}
          className="min-w-32 shrink-0 self-center rounded-full"
        >
          <SelectValue lang={locale} />
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}>
          <SelectGroup>
            {languages.map(({ value, label }) => (
              <SelectItem key={value} value={value} lang={value}>
                {label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}
