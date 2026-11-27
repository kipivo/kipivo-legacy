import { m } from "@kipivo/i18n/messages";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { TabsContent } from "@kipivo/ui/components/tabs";
import { useId, type ComponentProps, type ReactNode } from "react";
import type { DesktopAccount } from "../account/use-session";
import { ColorModeField } from "./color-mode";
import { DisplayNameField, MenuLabelField } from "./fields";
import { LanguageField } from "./language-field";
import { useLocale } from "./locale";
import { SettingsNavigation } from "./navigation";
import { ShortcutList } from "./shortcut-list";
import { WorkbenchSettings } from "./workbench";

function PreferenceGroup({
  title,
  hidden,
  children,
}: {
  title: string;
  hidden: boolean;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section hidden={hidden} aria-labelledby={heading}>
      <h2 id={heading} className="border-b pb-2.5 text-sm font-semibold">
        {title}
      </h2>
      <div className="divide-y">{children}</div>
    </section>
  );
}

export function PersonalSettingsScreen({
  account,
  onSaveName,
  ...menuLabelProps
}: ComponentProps<typeof MenuLabelField> & {
  account: DesktopAccount;
  onSaveName: (name: string) => Promise<void>;
}) {
  const { locale } = useLocale();
  const options = { locale };

  return (
    <main
      aria-label={m.desktopPersonalSettings({}, options)}
      className="h-dvh bg-background text-sm text-foreground [--text-sm:0.8125rem] [&_input]:text-sm [&_select]:text-sm"
    >
      <SettingsNavigation locale={locale}>
        {(items) => (
          <>
            <TabsContent value="account" keepMounted>
              <p className="mb-4 text-xs text-muted-foreground">
                {m.desktopSettingsAccount({}, options)}
              </p>
              <div
                hidden={!items.includes("email")}
                className="mb-4 flex min-w-0 items-center gap-2.5"
              >
                <InitialsAvatar name={account.name} />
                <dl className="min-w-0">
                  <dt className="text-xs text-muted-foreground">
                    {m.credentialEmail({}, options)}
                  </dt>
                  <dd className="break-all">{account.email}</dd>
                </dl>
              </div>
              <div hidden={!items.includes("name")}>
                <DisplayNameField name={account.name} onSave={onSaveName} />
              </div>
            </TabsContent>
            <TabsContent value="preferences" keepMounted>
              <div className="flex flex-col gap-8">
                <PreferenceGroup
                  title={m.desktopAppearanceAndLanguage({}, options)}
                  hidden={!items.includes("theme") && !items.includes("language")}
                >
                  {items.includes("theme") && (
                    <div className="py-4">
                      <ColorModeField />
                    </div>
                  )}
                  {items.includes("language") && (
                    <div className="py-4">
                      <LanguageField />
                    </div>
                  )}
                </PreferenceGroup>
                <PreferenceGroup
                  title={m.desktopAuthAccount({}, options)}
                  hidden={!items.includes("menu")}
                >
                  <div className="py-4">
                    <MenuLabelField {...menuLabelProps} />
                  </div>
                </PreferenceGroup>
              </div>
            </TabsContent>
            <TabsContent value="workbench">
              <WorkbenchSettings items={items} />
            </TabsContent>
            <TabsContent value="shortcuts">
              <ShortcutList items={items} />
            </TabsContent>
          </>
        )}
      </SettingsNavigation>
    </main>
  );
}
