import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const envelopeVersion = "v1";
const keyIdPattern = /^[a-zA-Z0-9_-]{1,32}$/;

function deriveKey(secret: string, purpose: string) {
  return Buffer.from(hkdfSync("sha256", secret, "kipivo", purpose, 32));
}

function sealRaw(key: Buffer, value: string, context?: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  if (context !== undefined) cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function openRaw(key: Buffer, payload: string, context?: string) {
  const bytes = Buffer.from(payload, "base64url");
  if (bytes.byteLength < 28) throw new Error("Encrypted payload is truncated.");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  if (context !== undefined) cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}

/**
 * Unversioned AES-256-GCM cipher preserved for backwards compatibility with
 * legacy persisted records (e.g., email settings and email jobs).
 */
export function createRawCipher(secret: string, purpose: string) {
  const key = deriveKey(secret, purpose);
  return {
    seal: (value: string, context?: string) => sealRaw(key, value, context),
    open: (value: string, context?: string) => openRaw(key, value, context),
  };
}

export interface SecretCipherOptions {
  currentKeyId: string;
  keys: Readonly<Record<string, string>>;
  purpose: string;
}

/**
 * Versioned envelope encryption (`v1.<keyId>.<payload>`) supporting zero-downtime
 * key rotation by keeping previous key IDs available for decryption.
 */
export function createSecretCipher({ currentKeyId, keys, purpose }: SecretCipherOptions) {
  if (!keyIdPattern.test(currentKeyId)) {
    throw new Error(`Invalid keyId "${currentKeyId}".`);
  }
  const derived = new Map<string, Buffer>();
  for (const [id, secret] of Object.entries(keys)) {
    if (!keyIdPattern.test(id)) throw new Error(`Invalid keyId "${id}".`);
    if (!secret) throw new Error(`Secret for keyId "${id}" must not be empty.`);
    derived.set(id, deriveKey(secret, `${purpose}:${id}`));
  }
  const activeKey = derived.get(currentKeyId);
  if (!activeKey) {
    throw new Error(`Current keyId "${currentKeyId}" is missing from keys.`);
  }

  function parseEnvelope(sealed: string) {
    const parts = sealed.split(".");
    if (parts.length !== 3 || parts[0] !== envelopeVersion) {
      throw new Error("Unsupported secret envelope format.");
    }
    const [, keyId, payload] = parts as [string, string, string];
    if (!keyIdPattern.test(keyId) || !payload) {
      throw new Error("Malformed secret envelope.");
    }
    return { keyId, payload };
  }

  return {
    currentKeyId,
    seal(value: string, context?: string) {
      return `${envelopeVersion}.${currentKeyId}.${sealRaw(activeKey, value, context)}`;
    },
    open(sealed: string, context?: string) {
      const { keyId, payload } = parseEnvelope(sealed);
      const key = derived.get(keyId);
      if (!key) throw new Error(`Unknown secret keyId "${keyId}".`);
      return openRaw(key, payload, context);
    },
    needsRotation(sealed: string) {
      const { keyId } = parseEnvelope(sealed);
      return keyId !== currentKeyId;
    },
    rotate(sealed: string, context?: string) {
      const plaintext = this.open(sealed, context);
      return this.seal(plaintext, context);
    },
  };
}

export function maskSecret(value: string, visibleSuffix = 4) {
  if (!value) return "";
  if (value.length <= visibleSuffix) return "•".repeat(value.length);
  return `••••${value.slice(-visibleSuffix)}`;
}
