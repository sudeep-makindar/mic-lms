// Pure permission logic, shared by the DAL and the UI. The database holds
// the role → permission mapping (seeded in 0001_security.sql); this file
// only evaluates an actor's already-loaded grants. RLS re-checks every query.

export type PermissionKey =
  | "members.read"
  | "members.manage"
  | "roles.grant"
  | "roles.grant_super"
  | "org.manage"
  | "departments.assign"
  | "cycles.manage"
  | "enrollment.manage"
  | "audit.read";

export type Grant = { permission: string; departmentId: string | null };

export type Actor = {
  memberId: string;
  email: string;
  fullName: string;
  image: string | null;
  roles: { roleKey: string; departmentId: string | null }[];
  grants: Grant[];
};

/** Held globally, or scoped to `departmentId` when one is given. */
export function can(actor: Actor, permission: PermissionKey, scope: { departmentId?: string | null } = {}): boolean {
  return actor.grants.some(
    (g) =>
      g.permission === permission &&
      (g.departmentId === null || (scope.departmentId != null && g.departmentId === scope.departmentId)),
  );
}

/** Held anywhere, global or for at least one department. */
export function canAnywhere(actor: Actor, permission: PermissionKey): boolean {
  return actor.grants.some((g) => g.permission === permission);
}

/** Departments the actor holds `permission` for; `"all"` when global. */
export function scopedDepartments(actor: Actor, permission: PermissionKey): "all" | string[] {
  if (can(actor, permission)) return "all";
  return actor.grants.filter((g) => g.permission === permission && g.departmentId).map((g) => g.departmentId!);
}

const ADMIN_PERMISSIONS: PermissionKey[] = [
  "members.read",
  "members.manage",
  "roles.grant",
  "org.manage",
  "cycles.manage",
  "enrollment.manage",
  "audit.read",
];

export function hasAdminAccess(actor: Actor): boolean {
  return ADMIN_PERMISSIONS.some((p) => canAnywhere(actor, p));
}

export class ForbiddenError extends Error {
  constructor(message = "You don't have permission to do that.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertCan(actor: Actor, permission: PermissionKey, scope: { departmentId?: string | null } = {}) {
  if (!can(actor, permission, scope)) throw new ForbiddenError();
}
