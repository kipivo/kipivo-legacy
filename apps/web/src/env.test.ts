import type { RuntimeEnv } from "@kipivo/env";
import { describe, expect, it } from "vitest";
import { getServerEnv } from "./env";

describe("Web API origin", () => {
  const parse = (development: boolean, runtimeEnv: RuntimeEnv) =>
    getServerEnv({ development, runtimeEnv }).apiOrigin;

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

describe("Web policy links", () => {
  it("reads full policy URLs from the Web runtime environment", () => {
    const { policyLinks } = getServerEnv({
      runtimeEnv: {
        WEB_TERMS_URL: " https://policies.example/legal/terms?version=2#accounts ",
        WEB_PRIVACY_URL: "http://localhost:3000/docs/privacy",
      },
    });
    expect(policyLinks).toEqual({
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
    const { policyLinks } = getServerEnv({
      runtimeEnv: { WEB_TERMS_URL: url, WEB_PRIVACY_URL: "https://policies.example/privacy" },
    });
    expect(policyLinks).toEqual({ terms: null, privacy: "https://policies.example/privacy" });
  });
});
