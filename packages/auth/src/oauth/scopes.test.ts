import { describe, expect, it } from "vitest";
import { hasRequiredScopes, mcpScopes, oauthScopes } from "./scopes";

describe("oauth & resource scopes", () => {
  it("exposes unified resource scopes and checks required grants", () => {
    expect(oauthScopes).toContain(mcpScopes.boardRead);
    expect(oauthScopes).toContain(mcpScopes.filesWrite);
    expect(oauthScopes).toContain(mcpScopes.orgRead);
    expect(oauthScopes).toContain(mcpScopes.orgWrite);

    expect(hasRequiredScopes(["openid", "board:read", "files:read"], ["board:read"])).toBe(true);
    expect(hasRequiredScopes(["openid", "board:read"], ["board:read", "board:write"])).toBe(false);
    expect(hasRequiredScopes([], [])).toBe(true);
  });
});
