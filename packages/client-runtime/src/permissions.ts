import { hasRequiredScopes, mcpScopes, type ResourceScope } from "@kipivo/auth/oauth-scopes";
import { hasPermission, type AccountRole, type Permission } from "@kipivo/rbac";
import { canAccessOrgBoard } from "@kipivo/rbac/org";

export interface ClientOperationRule {
  permission?: Permission;
  orgBoardAction?: "read" | "write";
  scopes?: readonly ResourceScope[];
}

export const CLIENT_GUARDED_OPERATIONS = {
  "admin.accounts.read": { permission: "accounts.read" },
  "admin.accounts.roles.update": { permission: "accounts.roles.update" },
  "admin.settings.manage": { permission: "settings.manage" },
  "admin.audit.read": { permission: "audit.read" },
  "board.read": { scopes: [mcpScopes.boardRead] },
  "board.write": { scopes: [mcpScopes.boardWrite] },
  "org.board.read": { orgBoardAction: "read", scopes: [mcpScopes.boardRead] },
  "org.board.write": { orgBoardAction: "write", scopes: [mcpScopes.boardWrite] },
  "files.read": { scopes: [mcpScopes.filesRead] },
  "files.write": { scopes: [mcpScopes.filesWrite] },
} as const satisfies Record<string, ClientOperationRule>;

export type ClientOperation = keyof typeof CLIENT_GUARDED_OPERATIONS;

export interface ClientPrincipal {
  role: AccountRole;
  orgRole?: string | null;
  /** When omitted (interactive first-party session), scope checks are not restricted. */
  scopes?: readonly string[];
}

/**
 * Client-side UX permission gate mirroring server RBAC and OAuth scopes.
 * Always keep the server authoritative; use this only to hide or disable UI controls.
 */
export function canPerformOperation(
  principal: ClientPrincipal | null,
  operation: ClientOperation,
): boolean {
  if (!principal) return false;
  const rule: ClientOperationRule = CLIENT_GUARDED_OPERATIONS[operation];

  if (rule.permission && !hasPermission(principal.role, rule.permission)) {
    return false;
  }
  if (rule.orgBoardAction) {
    if (!principal.orgRole || !canAccessOrgBoard(principal.orgRole, rule.orgBoardAction)) {
      return false;
    }
  }
  if (rule.scopes && principal.scopes !== undefined) {
    if (!hasRequiredScopes(principal.scopes, rule.scopes)) {
      return false;
    }
  }
  return true;
}

export function createPermissionGate(principal: ClientPrincipal | null) {
  return {
    can: (operation: ClientOperation) => canPerformOperation(principal, operation),
  };
}
