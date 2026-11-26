import { describe, expect, it } from "vitest";
import { createFeatureFlagEvaluator, resolveFeatureFlags } from "./feature-flags";

describe("hierarchical feature flags", () => {
  it("applies user > org > instance > default precedence", () => {
    const entries = [
      { key: "mcp_write", scope: "instance" as const, targetId: "", enabled: false },
      { key: "mcp_write", scope: "org" as const, targetId: "org_1", enabled: true },
      { key: "mcp_write", scope: "user" as const, targetId: "user_1", enabled: false },
      { key: "org_files", scope: "instance" as const, targetId: "", enabled: true },
    ];

    expect(
      resolveFeatureFlags(
        ["mcp_write", "org_files", "ai_beta"],
        entries,
        {
          orgId: "org_1",
          userId: "user_1",
        },
        { ai_beta: true },
      ),
    ).toEqual({
      mcp_write: false,
      org_files: true,
      ai_beta: true,
    });

    expect(
      resolveFeatureFlags(["mcp_write"], entries, { orgId: "org_1", userId: "user_2" }),
    ).toEqual({ mcp_write: true });

    expect(
      resolveFeatureFlags(["mcp_write"], entries, { orgId: "org_2", userId: "user_2" }),
    ).toEqual({ mcp_write: false });
  });

  it("evaluates flags through an injected store", async () => {
    const evaluator = createFeatureFlagEvaluator(
      {
        async findApplicable() {
          return [{ key: "agent_workspace", scope: "org", targetId: "org_9", enabled: true }];
        },
      },
      { agent_workspace: false },
    );

    expect(await evaluator.isEnabled("agent_workspace", { orgId: "org_9" })).toBe(true);
    expect(await evaluator.isEnabled("agent_workspace", { orgId: "org_0" })).toBe(false);
  });
});
