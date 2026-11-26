export interface SecretReference {
  scheme: string;
  path: string;
  raw: string;
}

export interface SecretProvider {
  readonly id: string;
  readonly scheme: string;
  resolve(reference: SecretReference): Promise<string | null>;
}

const referencePattern = /^([a-z][a-z0-9+.-]*):\/\/(.+)$/i;

export function parseSecretReference(raw: string): SecretReference | null {
  const match = referencePattern.exec(raw.trim());
  if (!match) return null;
  const scheme = match[1]!.toLowerCase();
  const path = match[2]!.trim();
  if (!path) return null;
  return { scheme, path, raw: raw.trim() };
}

export function createSecretProviderRegistry(providers: readonly SecretProvider[]) {
  const byScheme = new Map<string, SecretProvider>();
  for (const provider of providers) {
    const scheme = provider.scheme.toLowerCase();
    if (byScheme.has(scheme)) {
      throw new Error(`Duplicate secret provider registered for scheme "${scheme}".`);
    }
    byScheme.set(scheme, provider);
  }

  return {
    listSchemes: () => Array.from(byScheme.keys()),
    async resolve(rawReference: string): Promise<string | null> {
      const parsed = parseSecretReference(rawReference);
      if (!parsed) throw new Error(`Invalid secret reference: "${rawReference}".`);
      const provider = byScheme.get(parsed.scheme);
      if (!provider) throw new Error(`No secret provider registered for "${parsed.scheme}://".`);
      return provider.resolve(parsed);
    },
  };
}

export function createEnvSecretProvider(
  env: Readonly<Record<string, string | undefined>> = process.env,
  allowedPrefix?: string,
): SecretProvider {
  return {
    id: "env",
    scheme: "env",
    async resolve(reference) {
      const name = reference.path;
      if (!/^[A-Z_][A-Z0-9_]*$/.test(name)) return null;
      if (allowedPrefix && !name.startsWith(allowedPrefix)) return null;
      const value = env[name];
      return value !== undefined && value !== "" ? value : null;
    },
  };
}
