import {
  DashboardIcon,
  EditIcon,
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
import { useId, useState, type ComponentProps, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { accountClient, errorStatus, type CurrentAccount } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";
import { ThemeSwitch } from "@/features/i18n/theme-switch";
import {
  ChangeEmailSection,
  DeleteAccountSection,
  EmailVerificationBanner,
} from "./account-lifecycle";
import { ApiKeySettings } from "./api-keys";
import { ConnectedAppsSettings } from "./connected-apps";
import { GitHubAuthorizationNotice } from "./github-authorization";
import { OrganizationsSettings } from "./organizations";
import { SecuritySettings } from "./security";
import { SessionSettings } from "./sessions";

const sections = [
  { value: "profile", label: "Profile", icon: EditIcon },
  { value: "preferences", label: "Preferences", icon: SettingsIcon },
  { value: "security", label: "Security", icon: ShieldUserIcon },
  { value: "devices", label: "Devices", icon: MonitorIcon },
  { value: "organizations", label: "Organizations", icon: DashboardIcon },
] as const;

export function PersonalSettings({
  account,
  sessionId,
}: {
  account: CurrentAccount;
  sessionId: string;
}) {
  return (
    <Tabs defaultValue="profile" className="min-h-0 flex-1 gap-0">
      <GitHubAuthorizationNotice />
      <div className="shrink-0 border-b px-3 sm:px-6">
        <TabsList
          aria-label="Personal settings sections"
          variant="line"
          className="grid h-auto min-h-12 w-full grid-cols-5 gap-0 py-0 sm:flex sm:w-fit sm:gap-3"
        >
          {sections.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              className="min-h-12 gap-1 rounded-none px-1.5 text-xs group-data-horizontal/tabs:after:bottom-[-2px] sm:gap-2 sm:px-3 sm:text-sm"
            >
              <Icon aria-hidden="true" className="hidden sm:block" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <TabsContent value="profile" keepMounted className="px-4 py-5 sm:px-6 sm:py-6">
          <ProfileSettings account={account} />
        </TabsContent>
        <TabsContent value="preferences" keepMounted className="px-4 py-5 sm:px-6 sm:py-6">
          <PreferenceSettings account={account} />
        </TabsContent>
        <TabsContent value="security" className="px-4 py-5 sm:px-6 sm:py-6">
          <SecuritySettings account={account} />
          <Separator className="my-5" />
          <ApiKeySettings key={account.id} />
          <Separator className="my-5" />
          <DeleteAccountSection account={account} />
        </TabsContent>
        <TabsContent value="devices" className="px-4 py-5 sm:px-6 sm:py-6">
          <SessionSettings key={sessionId} accountId={account.id} sessionId={sessionId} />
          <Separator className="my-5" />
          <ConnectedAppsSettings />
        </TabsContent>
        <TabsContent value="organizations" className="px-4 py-5 sm:px-6 sm:py-6">
          <OrganizationsSettings accountId={account.id} />
        </TabsContent>
      </div>
    </Tabs>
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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        finalFocus={finalFocus}
        closeLabel="Close personal settings"
        className="flex h-[min(40rem,calc(100dvh-2rem))] max-h-none flex-col gap-0 overflow-hidden p-0 sm:h-[min(30rem,calc(100dvh-2rem))] sm:max-w-2xl"
      >
        <DialogHeader className="shrink-0 px-4 pt-5 pb-2 pe-12 sm:px-6 sm:pe-12">
          <DialogTitle className="text-lg font-semibold tracking-tight">
            Personal settings
          </DialogTitle>
          <DialogDescription className="sr-only">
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
