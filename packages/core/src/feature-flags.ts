export type FeatureFlagScope = "instance" | "org" | "user";

export interface FeatureFlagEntry {
  key: string;
  scope: FeatureFlagScope;
  targetId: string;
  enabled: boolean;
}

export interface FeatureFlagContext {
  orgId?: string | null;
  userId?: string | null;
}

export interface FeatureFlagStore {
  findApplicable(
    keys: readonly string[],
    context: FeatureFlagContext,
  ): Promise<readonly FeatureFlagEntry[]>;
}

/**
 * Resolves feature flags with deterministic precedence:
 * `user` override > `org` override > `instance` override > `defaults[key]` (`false`).
 */
export function resolveFeatureFlags<const K extends string>(
  keys: readonly K[],
  entries: readonly FeatureFlagEntry[],
  context: FeatureFlagContext = {},
  defaults: Partial<Record<K, boolean>> = {},
): Record<K, boolean> {
  const result = {} as Record<K, boolean>;
  for (const key of keys) {
    let instanceValue: boolean | undefined;
    let orgValue: boolean | undefined;
    let userValue: boolean | undefined;

    for (const entry of entries) {
      if (entry.key !== key) continue;
      if (entry.scope === "instance" && entry.targetId === "") {
        instanceValue = entry.enabled;
      } else if (entry.scope === "org" && context.orgId && entry.targetId === context.orgId) {
        orgValue = entry.enabled;
      } else if (entry.scope === "user" && context.userId && entry.targetId === context.userId) {
        userValue = entry.enabled;
      }
    }

    result[key] = userValue ?? orgValue ?? instanceValue ?? defaults[key] ?? false;
  }
  return result;
}

export function createFeatureFlagEvaluator(
  store: FeatureFlagStore,
  defaults: Readonly<Record<string, boolean>> = {},
) {
  return {
    async evaluate<const K extends string>(
      keys: readonly K[],
      context: FeatureFlagContext = {},
    ): Promise<Record<K, boolean>> {
      const entries = await store.findApplicable(keys, context);
      return resolveFeatureFlags(keys, entries, context, defaults as Partial<Record<K, boolean>>);
    },

    async isEnabled(key: string, context: FeatureFlagContext = {}): Promise<boolean> {
      const resolved = await this.evaluate([key], context);
      return resolved[key];
    },
  };
}
