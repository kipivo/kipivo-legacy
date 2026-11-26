import { describe, expect, it } from "vitest";
import { createRawCipher, createSecretCipher, maskSecret } from "./envelope";

describe("secret envelope encryption", () => {
  it("seals and opens values with AAD context and rejects tampering", () => {
    const cipher = createSecretCipher({
      currentKeyId: "k1",
      keys: { k1: "super-secret-master-key-0001" },
      purpose: "secrets/vault/v1",
    });

    const sealed = cipher.seal("sk-live-1234567890", "org:org_1:openai");
    expect(sealed.startsWith("v1.k1.")).toBe(true);
    expect(cipher.open(sealed, "org:org_1:openai")).toBe("sk-live-1234567890");
    expect(cipher.needsRotation(sealed)).toBe(false);

    expect(() => cipher.open(sealed, "org:org_2:openai")).toThrow();
    expect(() => cipher.open(`${sealed}x`, "org:org_1:openai")).toThrow();
  });

  it("supports zero-downtime key rotation across key versions", () => {
    const v1 = createSecretCipher({
      currentKeyId: "k1",
      keys: { k1: "old-master-key-material" },
      purpose: "secrets/vault/v1",
    });
    const oldSealed = v1.seal("webhook-signing-secret", "org:1");

    const v2 = createSecretCipher({
      currentKeyId: "k2",
      keys: { k1: "old-master-key-material", k2: "new-master-key-material" },
      purpose: "secrets/vault/v1",
    });

    expect(v2.needsRotation(oldSealed)).toBe(true);
    expect(v2.open(oldSealed, "org:1")).toBe("webhook-signing-secret");

    const rotated = v2.rotate(oldSealed, "org:1");
    expect(rotated.startsWith("v1.k2.")).toBe(true);
    expect(v2.needsRotation(rotated)).toBe(false);
    expect(v2.open(rotated, "org:1")).toBe("webhook-signing-secret");
  });

  it("preserves raw cipher compatibility and masks secret suffixes safely", () => {
    const raw = createRawCipher("legacy-secret", "email/resend/api-key/v1");
    const sealed = raw.seal("re_12345");
    expect(raw.open(sealed)).toBe("re_12345");

    expect(maskSecret("sk-live-abcdef")).toBe("••••cdef");
    expect(maskSecret("abc")).toBe("•••");
    expect(maskSecret("")).toBe("");
  });
});
