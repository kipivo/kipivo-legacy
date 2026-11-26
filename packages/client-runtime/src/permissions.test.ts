import { describe, expect, it } from "bun:test";
import { canPerformOperation, createPermissionGate } from "./permissions";

describe("client permission gate", () => {
  it("enforces RBAC role, org role, and OAuth/API-key scopes", () => {
    expect(canPerformOperation(null, "board.read")).toBe(false);

    const admin = createPermissionGate({ role: "admin", orgRole: "owner" });
    expect(admin.can("admin.accounts.read")).toBe(true);
    expect(admin.can("admin.settings.manage")).toBe(true);
    expect(admin.can("admin.audit.read")).toBe(true);
    expect(admin.can("org.board.write")).toBe(true);

    const member = createPermissionGate({ role: "member", orgRole: null });
    expect(member.can("admin.accounts.read")).toBe(false);
    expect(member.can("board.write")).toBe(true);
    expect(member.can("org.board.read")).toBe(false);

    const scopedClient = createPermissionGate({
      role: "member",
      orgRole: "member",
      scopes: ["board:read", "files:read"],
    });
    expect(scopedClient.can("board.read")).toBe(true);
    expect(scopedClient.can("board.write")).toBe(false);
    expect(scopedClient.can("org.board.read")).toBe(true);
    expect(scopedClient.can("org.board.write")).toBe(false);
    expect(scopedClient.can("files.read")).toBe(true);
    expect(scopedClient.can("files.write")).toBe(false);
  });
});
