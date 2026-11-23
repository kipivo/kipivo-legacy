import { createEnv, type RuntimeEnv } from "@kipivo/env";
import { describe, expect, it } from "vitest";
import { resolveApiOrigin, resolvePolicyLinks, webEnv } from "./env.server";

describe("resolveApiOrigin", () => {
  const parse = (development: boolean, runtimeEnv: RuntimeEnv) => {
    const env = createEnv(webEnv, { runtimeEnv });
    return resolveApiOrigin(env.API_ORIGIN, development);
  };

  it("uses localhost when the API origin is unset in development", () => {
    expect(parse(true, { API_ORIGIN: " " })).toBe("http://127.0.0.1:3001");
    expect(parse(false, {})).toBeNull();
  });

  it("accepts only an HTTP(S) origin and does not replace invalid input with localhost", () => {
    expect(parse(false, { API_ORIGIN: "https://api.example/" })).toBe("https://api.example");
    expect(parse(true, { API_ORIGIN: "https://api.example/path" })).toBeNull();
    expect(parse(true, { API_ORIGIN: "ftp://api.example" })).toBeNull();
  });
});

describe("resolvePolicyLinks", () => {
  it("reads full policy URLs from the Web runtime environment", () => {
    const links = resolvePolicyLinks(
      createEnv(webEnv, {
        runtimeEnv: {
          WEB_TERMS_URL: " https://policies.example/legal/terms?version=2#accounts ",
          WEB_PRIVACY_URL: "http://localhost:3000/docs/privacy",
        },
      }),
    );
    expect(links).toEqual({
      terms: "https://policies.example/legal/terms?version=2#accounts",
      privacy: "http://localhost:3000/docs/privacy",
    });
  });

  it.each([
    " ",
    "/terms",
    "//policies.example/terms",
    "javascript:alert(1)",
    "https://user@host.test",
  ])("omits an invalid or empty terms URL without hiding the privacy link (%s)", (url) => {
    const links = resolvePolicyLinks(
      createEnv(webEnv, {
        runtimeEnv: { WEB_TERMS_URL: url, WEB_PRIVACY_URL: "https://policies.example/privacy" },
      }),
    );
    expect(links).toEqual({ terms: null, privacy: "https://policies.example/privacy" });
  });
});
