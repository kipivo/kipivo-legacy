import { m } from "@kipivo/i18n/messages";

export function organizationRoleLabel(role: string) {
  switch (role) {
    case "owner":
      return m.settingsOrgOwner();
    case "admin":
      return m.settingsOrgAdmin();
    case "member":
      return m.settingsOrgMember();
    default:
      return role;
  }
}
