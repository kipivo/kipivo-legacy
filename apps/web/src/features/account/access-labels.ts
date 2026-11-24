import type { AccountRole, Permission } from "@kipivo/rbac";

export const roleLabel: Record<AccountRole, string> = {
  member: "Member",
  admin: "Administrator",
};

export const providerLabel: Record<string, string> = {
  credential: "Password",
  github: "GitHub",
  google: "Google",
};

export const permissionLabel: Record<Permission, string> = {
  "account.read": "View their own account",
  "accounts.read": "View all accounts",
  "settings.manage": "Manage instance settings",
  "accounts.roles.update": "Change account roles",
  "accounts.sessions.revoke": "Sign out other accounts’ devices",
  "accounts.sign_in_links.send": "Send account sign-in links",
  "audit.read": "View the administrator audit log",
};
