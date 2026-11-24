import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";

const ac = createAccessControl({ ...defaultStatements, board: ["read", "write"] } as const);

const roles = {
  owner: ac.newRole({ ...ownerAc.statements, board: ["read", "write"] }),
  admin: ac.newRole({ ...adminAc.statements, board: ["read", "write"] }),
  member: ac.newRole({ ...memberAc.statements, board: ["read", "write"] }),
};

export const orgAccess = { ac, roles };

export function canAccessOrgBoard(storedRole: string, action: "read" | "write") {
  return storedRole.split(",").some((value) => {
    const role = value.trim();
    return (
      Object.hasOwn(roles, role) &&
      roles[role as keyof typeof roles].authorize({ board: [action] }).success
    );
  });
}
