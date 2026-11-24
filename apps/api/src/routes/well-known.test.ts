import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Authentication } from "../runtime/services";

describe("OAuth discovery routes", () => {
  it("returns 503 when authentication is unconfigured", async () => {
    const app = createApp();
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/.well-known/openid-configuration",
      "/.well-known/oauth-protected-resource",
    ]) {
      const response = await app.request(path);
      expect(response.status).toBe(503);
    }
  });

  it("serves authorization server, OpenID configuration, and protected resource metadata", async () => {
    const authorizationServer = vi.fn(async () =>
      Response.json({
        issuer: "https://app.example",
        device_authorization_endpoint: "https://app.example/api/auth/device/code",
      }),
    );
    const openIdConfiguration = vi.fn(async () =>
      Response.json({
        issuer: "https://app.example",
        jwks_uri: "https://app.example/api/auth/jwks",
      }),
    );
    const protectedResource = vi.fn(() =>
      Response.json({
        resource: "https://app.example",
        authorization_servers: ["https://app.example"],
      }),
    );
    const authentication: Authentication = {
      handle: async () => new Response(null, { status: 204 }),
      identify: () => ({ readSession: async () => null, getActorId: async () => undefined }),
      discovery: { authorizationServer, openIdConfiguration, protectedResource },
      trustedOrigins: ["https://app.example"],
      cookiePrefix: "kipivo",
    };

    const app = createApp({ authentication });

    const authServer = await app.request("/.well-known/oauth-authorization-server");
    expect(authServer.status).toBe(200);
    expect(await authServer.json()).toMatchObject({
      issuer: "https://app.example",
      device_authorization_endpoint: "https://app.example/api/auth/device/code",
    });

    const oidc = await app.request("/.well-known/openid-configuration");
    expect(oidc.status).toBe(200);
    expect(await oidc.json()).toMatchObject({
      jwks_uri: "https://app.example/api/auth/jwks",
    });

    const resource = await app.request("/.well-known/oauth-protected-resource");
    expect(resource.status).toBe(200);
    expect(await resource.json()).toEqual({
      resource: "https://app.example",
      authorization_servers: ["https://app.example"],
    });
  });
});
