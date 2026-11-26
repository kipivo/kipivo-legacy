export const oauthIdentityScopes = ["openid", "profile", "email", "offline_access"] as const;

export const mcpScopes = {
  boardRead: "board:read",
  boardWrite: "board:write",
  filesRead: "files:read",
  filesWrite: "files:write",
  orgRead: "org:read",
  orgWrite: "org:write",
} as const;

export type ResourceScope = (typeof mcpScopes)[keyof typeof mcpScopes];

export const oauthScopes = [...oauthIdentityScopes, ...Object.values(mcpScopes)];

export function hasRequiredScopes(
  granted: readonly string[],
  required: readonly ResourceScope[],
): boolean {
  if (!required.length) return true;
  const set = new Set(granted);
  return required.every((scope) => set.has(scope));
}
