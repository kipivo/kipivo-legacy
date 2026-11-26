import { describe, expect, it } from "vitest";
import {
  createEnvSecretProvider,
  createSecretProviderRegistry,
  parseSecretReference,
} from "./provider";

describe("secret provider registry", () => {
  it("parses secret references and resolves across registered providers", async () => {
    expect(parseSecretReference("env://KIPIVO_OPENAI_KEY")).toEqual({
      scheme: "env",
      path: "KIPIVO_OPENAI_KEY",
      raw: "env://KIPIVO_OPENAI_KEY",
    });
    expect(parseSecretReference("not-a-reference")).toBeNull();

    const registry = createSecretProviderRegistry([
      createEnvSecretProvider({ KIPIVO_OPENAI_KEY: "sk-test", OTHER_KEY: "blocked" }, "KIPIVO_"),
      {
        id: "memory",
        scheme: "vault",
        async resolve(ref) {
          return ref.path === "org/1/stripe" ? "whsec_123" : null;
        },
      },
    ]);

    expect(registry.listSchemes()).toEqual(["env", "vault"]);
    expect(await registry.resolve("env://KIPIVO_OPENAI_KEY")).toBe("sk-test");
    expect(await registry.resolve("env://OTHER_KEY")).toBeNull();
    expect(await registry.resolve("vault://org/1/stripe")).toBe("whsec_123");
    await expect(registry.resolve("unknown://foo")).rejects.toThrow("No secret provider");
  });
});
