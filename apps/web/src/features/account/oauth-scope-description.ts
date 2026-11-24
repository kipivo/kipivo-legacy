import { mcpScopes } from "@kipivo/auth/oauth-scopes";
import { m } from "@kipivo/i18n/messages";

const descriptions: Record<string, () => string> = {
  openid: m.oauthScopeOpenId,
  profile: m.oauthScopeProfile,
  email: m.oauthScopeEmail,
  offline_access: m.oauthScopeOfflineAccess,
  [mcpScopes.boardRead]: m.oauthScopeBoardRead,
  [mcpScopes.boardWrite]: m.oauthScopeBoardWrite,
  [mcpScopes.filesRead]: m.oauthScopeFilesRead,
};

export function oauthScopeDescription(scope: string) {
  return Object.hasOwn(descriptions, scope)
    ? descriptions[scope]!()
    : m.oauthScopeUnknown({ scope });
}
