import "server-only";
import { and, desc, eq, lt, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Actor, assertCan } from "@/server/auth/permissions";
import { auditLog, members } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";

export const AUDITED_ENTITIES = [
  "members",
  "member_roles",
  "department_memberships",
  "departments",
  "pillars",
  "ffcs_cycles",
  "ffcs_enrollments",
] as const;

export async function listAudit(
  actor: Actor,
  filters: { entityType?: string; entityId?: string; before?: number; limit?: number } = {},
) {
  assertCan(actor, "audit.read");
  const actorMember = alias(members, "actor_member");
  return withMember(actor.memberId, (tx) => {
    const where: SQL[] = [];
    if (filters.entityType) where.push(eq(auditLog.entityType, filters.entityType));
    if (filters.entityId) where.push(eq(auditLog.entityId, filters.entityId));
    if (filters.before) where.push(lt(auditLog.id, filters.before));
    return tx
      .select({
        id: auditLog.id,
        at: auditLog.at,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        before: auditLog.before,
        after: auditLog.after,
        reason: auditLog.reason,
        actorName: actorMember.fullName,
      })
      .from(auditLog)
      .leftJoin(actorMember, eq(actorMember.id, auditLog.actorMemberId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(auditLog.id))
      .limit(Math.min(filters.limit ?? 100, 500));
  });
}
