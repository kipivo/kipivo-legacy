import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import {
  DashboardIcon,
  EditIcon,
  KeyboardIcon,
  MonitorIcon,
  SettingsIcon,
  ShieldUserIcon,
} from "@kipivo/ui/icons";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { Input } from "@kipivo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { Separator } from "@kipivo/ui/components/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kipivo/ui/components/tabs";
import {
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { accountClient, errorStatus, type CurrentAccount } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";
import { ThemeSwitch } from "@/features/i18n/theme-switch";
import { matchesUserShortcut } from "@/features/workspace/shortcuts";
import { useLocale } from "@/store/locale";
import { useWorkspaceShortcuts } from "@/store/shortcuts";
import {
  ChangeEmailSection,
  DeleteAccountSection,
  EmailVerificationBanner,
} from "./account-lifecycle";
import { ApiKeySettings } from "./api-keys";
import { ConnectedAppsSettings } from "./connected-apps";
import { GitHubAuthorizationNotice } from "./github-authorization";
import { OrgsSettings } from "./orgs/settings";
import { SecuritySettings } from "./security";
import { SessionSettings } from "./sessions";
import { ShortcutSettings } from "./shortcuts";

const sections = {
  profile: { label: "Profile", icon: EditIcon },
  preferences: { label: "Preferences", icon: SettingsIcon },
  shortcuts: { label: m.desktopSettingsShortcuts, icon: KeyboardIcon },
  security: { label: "Security", icon: ShieldUserIcon },
  devices: { label: "Devices", icon: MonitorIcon },
  orgs: { label: "Organizations", icon: DashboardIcon },
};

function sectionText(label: (typeof sections)[keyof typeof sections]["label"], locale: Locale) {
  return typeof label === "string"
    ? { title: label, lang: "en" }
    : { title: label({}, { locale }), lang: locale };
}

function SettingsPanel({
  section,
  keepMounted,
  children,
}: {
  section: keyof typeof sections;
  keepMounted?: boolean;
  children: ReactNode;
}) {
  const { locale } = useLocale();
  const { title, lang } = sectionText(sections[section].label, locale);
  return (
    <TabsContent
      value={section}
      lang={lang}
      keepMounted={keepMounted}
      className="flex min-h-0 min-w-0 flex-col"
    >
      <h2 className="shrink-0 border-b ps-4 pe-12 py-3.5 text-base font-semibold tracking-tight @min-[40rem]/settings:ps-6">
        {title}
      </h2>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 @min-[32rem]/settings:px-5 @min-[40rem]/settings:p-6">
        {children}
      </div>
    </TabsContent>
  );
}

export function PersonalSettings({
  account,
  sessionId,
}: {
  account: CurrentAccount;
  sessionId: string;
}) {
  const { locale } = useLocale();
  return (
    <div className="@container/settings flex min-h-0 min-w-0 flex-1 flex-col">
      <GitHubAuthorizationNotice />
      <Tabs defaultValue="profile" orientation="vertical" className="min-h-0 min-w-0 flex-1 gap-0">
        <div className="w-12 shrink-0 overflow-y-auto overscroll-contain border-e bg-muted/45 px-0.5 py-3 @min-[40rem]/settings:w-48 @min-[40rem]/settings:p-3">
          <TabsList
            aria-label="Personal settings sections"
            activateOnFocus
            className="w-full gap-1 bg-transparent p-0"
          >
            {Object.entries(sections).map(([value, { label, icon: Icon }]) => {
              const { title, lang } = sectionText(label, locale);
              return (
                <TabsTrigger
                  key={value}
                  value={value}
                  lang={lang}
                  title={title}
                  className="h-9 flex-none gap-2.5 rounded-md px-0 text-[13px] hover:bg-muted group-data-vertical/tabs:justify-center data-active:bg-primary data-active:text-primary-foreground pointer-coarse:min-h-11 @min-[40rem]/settings:px-2.5 @min-[40rem]/settings:group-data-vertical/tabs:justify-start dark:data-active:border-transparent dark:data-active:bg-primary dark:data-active:text-primary-foreground"
                >
                  <Icon aria-hidden="true" />
                  <span className="sr-only @min-[40rem]/settings:not-sr-only">{title}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
        <SettingsPanel section="profile" keepMounted>
          <ProfileSettings account={account} />
        </SettingsPanel>
        <SettingsPanel section="preferences" keepMounted>
          <PreferenceSettings account={account} />
        </SettingsPanel>
        <SettingsPanel section="shortcuts">
          <ShortcutSettings />
        </SettingsPanel>
        <SettingsPanel section="security">
          <SecuritySettings account={account} />
          <Separator className="my-5" />
          <ApiKeySettings key={account.id} />
          <Separator className="my-5" />
          <DeleteAccountSection account={account} />
        </SettingsPanel>
        <SettingsPanel section="devices">
          <SessionSettings key={sessionId} sessionId={sessionId} />
          <Separator className="my-5" />
          <ConnectedAppsSettings />
        </SettingsPanel>
        <SettingsPanel section="orgs">
          <OrgsSettings accountId={account.id} />
        </SettingsPanel>
      </Tabs>
    </div>
  );
}

export function PersonalSettingsDialog({
  account,
  sessionId,
  onClose,
  finalFocus,
}: {
  account: CurrentAccount;
  sessionId: string;
  onClose: () => void;
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
}) {
  const { bindings } = useWorkspaceShortcuts();
  const popup = useRef<HTMLDivElement>(null);

  function shouldClose(event: KeyboardEvent) {
    if (!matchesUserShortcut(event, bindings.closeDialog)) return false;
    const target = event.target;
    if (!(target instanceof Element) || !popup.current) return false;
    return (
      target.closest('[role="dialog"], [role="alertdialog"]') === popup.current &&
      !target.closest('[data-shortcut-recorder], [role="menu"], [role="listbox"]') &&
      !popup.current.querySelector(
        '[aria-haspopup][aria-expanded="true"], [role="combobox"][aria-expanded="true"]',
      )
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (details.reason === "escape-key" && !shouldClose(details.event)) {
          details.cancel();
          details.allowPropagation();
          return;
        }
        if (!open) onClose();
      }}
    >
      <DialogContent
        ref={popup}
        finalFocus={finalFocus}
        closeLabel="Close personal settings"
        onKeyDown={(event) => {
          // Base UI handles Escape after nested popups and composition have had a chance to consume it.
          if (event.key === "Escape" || !shouldClose(event.nativeEvent)) return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
        className="flex h-160 w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Personal settings</DialogTitle>
          <DialogDescription>
            Manage your profile, preferences, sign-in methods, and devices.
          </DialogDescription>
        </DialogHeader>
        <PersonalSettings account={account} sessionId={sessionId} />
      </DialogContent>
    </Dialog>
  );
}

type SaveState = "idle" | "saving" | "saved" | "failed";

function SaveFeedback({ state, label }: { state: SaveState; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={state === "saving"}>
        {state === "saving" ? "Saving…" : label}
      </Button>
      {state === "saved" && <span role="status">Changes saved.</span>}
      {state === "failed" && (
        <span role="alert" className="text-destructive">
          Could not save these settings. Try again.
        </span>
      )}
    </div>
  );
}

function ProfileSettings({ account }: { account: CurrentAccount }) {
  const nameId = useId();
  const { session, refresh } = useAccountSession();
  const emailVerified = session.status === "signed-in" ? session.emailVerified : undefined;
  const [state, setState] = useState<SaveState>("idle");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    setState("saving");
    try {
      if (name !== account.name) await authRequest("/update-user", { body: { name } });
      setState("saved");
      await refresh();
    } catch (error) {
      setState("failed");
      if (authErrorStatus(error) === 401) await refresh();
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3 rounded-xl border bg-muted/35 px-4 py-3">
        <InitialsAvatar name={account.name} />
        <div className="min-w-0">
          <p className="truncate font-medium">{account.name}</p>
          <p className="truncate text-muted-foreground">{account.email}</p>
        </div>
      </div>
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={nameId}>Display name</FieldLabel>
            <Input
              id={nameId}
              name="name"
              autoComplete="name"
              defaultValue={account.name}
              required
              pattern={".*\\S.*"}
              maxLength={128}
              disabled={state === "saving"}
              onChange={() => setState("idle")}
            />
            <FieldDescription>This is how your name appears in Kipivo.</FieldDescription>
          </Field>
        </FieldGroup>
        <SaveFeedback state={state} label="Save profile" />
      </form>
      <EmailVerificationBanner email={account.email} verified={emailVerified} />
      <Separator />
      <ChangeEmailSection account={account} verified={emailVerified} />
    </div>
  );
}

const menuLabels = [
  { value: "name", label: "Name" },
  { value: "email", label: "Email address" },
] as const;

function PreferenceSettings({ account }: { account: CurrentAccount }) {
  const labelId = useId();
  const { refresh } = useAccountSession();
  const [state, setState] = useState<SaveState>("idle");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    const menuLabel = new FormData(event.currentTarget).get("label") === "email" ? "email" : "name";
    setState("saving");
    try {
      const api = await accountClient();
      await api.accounts.me.settings.update({ menuLabel });
      setState("saved");
      await refresh();
    } catch (error) {
      setState("failed");
      if ([401, 403].includes(errorStatus(error) ?? 0)) await refresh();
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">Appearance</h3>
          <p className="mt-1 text-muted-foreground">Changes apply to this browser.</p>
        </div>
        <ThemeSwitch />
      </div>
      <Separator />
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <FieldGroup>
          <Field className="max-w-fit">
            <FieldLabel htmlFor={labelId}>Show in account menu</FieldLabel>
            <Select
              name="label"
              items={menuLabels}
              defaultValue={account.settings.menuLabel}
              onValueChange={() => setState("idle")}
              disabled={state === "saving"}
            >
              <SelectTrigger id={labelId} className="min-w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectGroup>
                  {menuLabels.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription>
              This preference follows your account across devices.
            </FieldDescription>
          </Field>
        </FieldGroup>
        <SaveFeedback state={state} label="Save preferences" />
      </form>
    </div>
  );
}
