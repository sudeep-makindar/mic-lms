import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { type Actor, assertCan, can, ForbiddenError } from "@/server/auth/permissions";
import { memberRoles, roles } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { UserError } from "./errors";

export async function listRoles(actor: Actor) {
  return withMember(actor.memberId, (tx) => tx.select().from(roles).orderBy(asc(roles.rank)));
}

export async function grantRole(
  actor: Actor,
  memberId: string,
  roleKey: string,
  departmentId: string | null,
  reason?: string,
) {
  assertCan(actor, "roles.grant");
  if (roleKey === "super_admin" && !can(actor, "roles.grant_super")) throw new ForbiddenError();

  await withMember(
    actor.memberId,
    async (tx) => {
      const [role] = await tx.select().from(roles).where(eq(roles.key, roleKey));
      if (!role) throw new UserError("Unknown role.");
      if (role.departmentScoped && !departmentId) throw new UserError(`${role.label} needs a department.`);
      const dept = role.departmentScoped ? departmentId : null;

      const existing = await tx
        .select({ id: memberRoles.id, departmentId: memberRoles.departmentId })
        .from(memberRoles)
        .where(
          and(eq(memberRoles.memberId, memberId), eq(memberRoles.roleKey, roleKey), isNull(memberRoles.revokedAt)),
        );
      if (existing.some((e) => e.departmentId === dept)) throw new UserError("They already have that role.");

      await tx
        .insert(memberRoles)
        .values({ memberId, roleKey, departmentId: dept, grantedBy: actor.memberId, reason: reason?.trim() || null });
    },
    { reason },
  );
}

export async function revokeRole(actor: Actor, grantId: string, reason?: string) {
  assertCan(actor, "roles.grant");
  await withMember(
    actor.memberId,
    async (tx) => {
      const [g] = await tx.select().from(memberRoles).where(eq(memberRoles.id, grantId));
      if (!g || g.revokedAt) throw new UserError("That role was already removed.");
      if (g.roleKey === "super_admin") {
        if (!can(actor, "roles.grant_super")) throw new ForbiddenError();
        // Never leave the club without a Super Admin.
        const supers = await tx
          .select({ id: memberRoles.id })
          .from(memberRoles)
          .where(and(eq(memberRoles.roleKey, "super_admin"), isNull(memberRoles.revokedAt)));
        if (supers.length <= 1) throw new UserError("This is the last Super Admin. Grant another one first.");
      }
      const updated = await tx
        .update(memberRoles)
        .set({ revokedAt: new Date(), revokedBy: actor.memberId })
        .where(eq(memberRoles.id, grantId))
        .returning({ id: memberRoles.id });
      if (updated.length === 0) throw new ForbiddenError();
    },
    { reason },
  );
}
