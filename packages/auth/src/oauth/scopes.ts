export const oauthIdentityScopes = ["openid", "profile", "email", "offline_access"] as const;

export const mcpScopes = {
  boardRead: "board:read",
  boardWrite: "board:write",
  filesRead: "files:read",
} as const;

export const oauthScopes = [...oauthIdentityScopes, ...Object.values(mcpScopes)];
