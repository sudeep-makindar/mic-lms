import "server-only";
import { and, asc, eq, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { type Actor, assertCan, canAnywhere, ForbiddenError } from "@/server/auth/permissions";
import { isAllowedDomain, revokeSessionsForMember } from "@/server/auth/roster";
import {
  departmentMemberships,
  departments,
  ffcsCycles,
  ffcsEnrollments,
  memberRoles,
  members,
  roles,
} from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { UserError } from "./errors";

export const memberInput = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email"))
    .refine(isAllowedDomain, "Must be a @vitstudent.ac.in address"),
  fullName: z.string().trim().min(2, "Enter the member's name").max(120),
  regNo: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .optional()
    .transform((v) => v || undefined),
});
export type MemberInput = z.infer<typeof memberInput>;

export type MemberFilters = {
  q?: string;
  status?: "invited" | "active" | "revoked" | "alumni";
  departmentId?: string;
  roleKey?: string;
  cycleId?: string;
};

export type MemberRow = {
  id: string;
  fullName: string;
  email: string;
  regNo: string | null;
  status: "invited" | "active" | "revoked" | "alumni";
  departments: { id: string; name: string; isPrimary: boolean }[];
  roles: { key: string; label: string; departmentName: string | null }[];
  ffcs: { cycleId: string; cycleName: string; status: "enrolled" | "withdrawn" | "exempt" }[];
};

/** Member list. RLS scopes department leads to their own departments. */
export async function listMembers(actor: Actor, filters: MemberFilters = {}): Promise<MemberRow[]> {
  if (!canAnywhere(actor, "members.read")) throw new ForbiddenError();

  return withMember(actor.memberId, async (tx) => {
    const where: SQL[] = [];
    if (filters.status) where.push(eq(members.status, filters.status));
    if (filters.q) {
      const like = `%${filters.q.trim()}%`;
      where.push(or(ilike(members.fullName, like), ilike(members.email, like), ilike(members.regNo, like))!);
    }
    const base = await tx
      .select()
      .from(members)
      .where(where.length ? and(...where) : undefined)
      .orderBy(asc(members.fullName));
    if (base.length === 0) return [];
    const ids = base.map((m) => m.id);

    const [deptRows, roleRows, ffcsRows] = await Promise.all([
      tx
        .select({
          memberId: departmentMemberships.memberId,
          id: departments.id,
          name: departments.name,
          isPrimary: departmentMemberships.isPrimary,
        })
        .from(departmentMemberships)
        .innerJoin(departments, eq(departments.id, departmentMemberships.departmentId))
        .where(and(inArray(departmentMemberships.memberId, ids), isNull(departmentMemberships.endedAt))),
      tx
        .select({
          memberId: memberRoles.memberId,
          key: roles.key,
          label: roles.label,
          departmentName: departments.name,
        })
        .from(memberRoles)
        .innerJoin(roles, eq(roles.key, memberRoles.roleKey))
        .leftJoin(departments, eq(departments.id, memberRoles.departmentId))
        .where(and(inArray(memberRoles.memberId, ids), isNull(memberRoles.revokedAt))),
      tx
        .select({
          memberId: ffcsEnrollments.memberId,
          cycleId: ffcsCycles.id,
          cycleName: ffcsCycles.name,
          status: ffcsEnrollments.status,
        })
        .from(ffcsEnrollments)
        .innerJoin(ffcsCycles, eq(ffcsCycles.id, ffcsEnrollments.cycleId))
        .where(inArray(ffcsEnrollments.memberId, ids)),
    ]);

    const rows: MemberRow[] = base.map((m) => ({
      id: m.id,
      fullName: m.fullName,
      email: m.email,
      regNo: m.regNo,
      status: m.status,
      departments: deptRows
        .filter((d) => d.memberId === m.id)
        .map(({ id, name, isPrimary }) => ({ id, name, isPrimary })),
      roles: roleRows
        .filter((r) => r.memberId === m.id)
        .map(({ key, label, departmentName }) => ({ key, label, departmentName })),
      ffcs: ffcsRows
        .filter((f) => f.memberId === m.id)
        .map(({ cycleId, cycleName, status }) => ({ cycleId, cycleName, status })),
    }));

    return rows.filter(
      (r) =>
        (!filters.departmentId || r.departments.some((d) => d.id === filters.departmentId)) &&
        (!filters.roleKey || r.roles.some((x) => x.key === filters.roleKey)) &&
        (!filters.cycleId || r.ffcs.some((f) => f.cycleId === filters.cycleId && f.status !== "withdrawn")),
    );
  });
}

export async function getMember(actor: Actor, memberId: string) {
  if (!canAnywhere(actor, "members.read") && memberId !== actor.memberId) throw new ForbiddenError();
  return withMember(actor.memberId, async (tx) => {
    const [m] = await tx.select().from(members).where(eq(members.id, memberId));
    if (!m) return null;
    const [deptRows, roleRows, ffcsRows] = await Promise.all([
      tx
        .select({
          membershipId: departmentMemberships.id,
          id: departments.id,
          name: departments.name,
          isPrimary: departmentMemberships.isPrimary,
          startedAt: departmentMemberships.startedAt,
        })
        .from(departmentMemberships)
        .innerJoin(departments, eq(departments.id, departmentMemberships.departmentId))
        .where(and(eq(departmentMemberships.memberId, memberId), isNull(departmentMemberships.endedAt))),
      tx
        .select({
          grantId: memberRoles.id,
          key: roles.key,
          label: roles.label,
          departmentId: memberRoles.departmentId,
          departmentName: departments.name,
          grantedAt: memberRoles.grantedAt,
        })
        .from(memberRoles)
        .innerJoin(roles, eq(roles.key, memberRoles.roleKey))
        .leftJoin(departments, eq(departments.id, memberRoles.departmentId))
        .where(and(eq(memberRoles.memberId, memberId), isNull(memberRoles.revokedAt))),
      tx
        .select({
          enrollmentId: ffcsEnrollments.id,
          cycleId: ffcsCycles.id,
          cycleName: ffcsCycles.name,
          cycleStatus: ffcsCycles.status,
          status: ffcsEnrollments.status,
          evaluationDepartmentId: ffcsEnrollments.evaluationDepartmentId,
          enrolledAt: ffcsEnrollments.enrolledAt,
        })
        .from(ffcsEnrollments)
        .innerJoin(ffcsCycles, eq(ffcsCycles.id, ffcsEnrollments.cycleId))
        .where(eq(ffcsEnrollments.memberId, memberId)),
    ]);
    return { ...m, departments: deptRows, roles: roleRows, enrollments: ffcsRows };
  });
}

export async function addMember(actor: Actor, input: MemberInput) {
  assertCan(actor, "members.manage");
  const data = memberInput.parse(input);
  return withMember(actor.memberId, async (tx) => {
    const [existing] = await tx.select({ id: members.id }).from(members).where(eq(members.email, data.email));
    if (existing) throw new UserError("That email is already on the roster.");
    if (data.regNo) {
      const [dup] = await tx.select({ id: members.id }).from(members).where(eq(members.regNo, data.regNo));
      if (dup) throw new UserError("That registration number is already on the roster.");
    }
    const [row] = await tx
      .insert(members)
      .values({ ...data, invitedBy: actor.memberId })
      .returning({ id: members.id });
    return row.id;
  });
}

export async function updateMemberDetails(
  actor: Actor,
  memberId: string,
  input: Pick<MemberInput, "fullName" | "regNo">,
) {
  assertCan(actor, "members.manage");
  const data = memberInput.pick({ fullName: true, regNo: true }).parse(input);
  await withMember(actor.memberId, async (tx) => {
    const updated = await tx
      .update(members)
      .set({ fullName: data.fullName, regNo: data.regNo ?? null })
      .where(eq(members.id, memberId))
      .returning({ id: members.id });
    if (updated.length === 0) throw new ForbiddenError();
  });
}

/**
 * Revoke / reactivate / mark alumni. Revoking also signs the member out
 * everywhere. A reason is required and lands in the audit log.
 */
export async function setMemberStatus(
  actor: Actor,
  memberId: string,
  status: "active" | "revoked" | "alumni",
  reason: string,
) {
  assertCan(actor, "members.manage");
  const why = reason.trim();
  if (why.length < 3) throw new UserError("Give a short reason; it goes in the audit log.");
  if (memberId === actor.memberId && status !== "active") throw new UserError("You can't revoke your own access.");

  await withMember(
    actor.memberId,
    async (tx) => {
      const [m] = await tx.select().from(members).where(eq(members.id, memberId));
      if (!m) throw new ForbiddenError();
      const next = status === "active" ? (m.authUserId ? "active" : "invited") : status;
      // RLS refuses this for super admins unless the actor is one too.
      const updated = await tx
        .update(members)
        .set({ status: next, statusReason: why, revokedAt: status === "active" ? null : new Date() })
        .where(eq(members.id, memberId))
        .returning({ id: members.id });
      if (updated.length === 0) throw new ForbiddenError("Only a Super Admin can change another Super Admin.");
    },
    { reason: why },
  );
  if (status !== "active") await revokeSessionsForMember(memberId);
}

/** Members the actor may see, for pickers. */
export async function listMemberOptions(actor: Actor) {
  if (!canAnywhere(actor, "members.read")) throw new ForbiddenError();
  return withMember(actor.memberId, (tx) =>
    tx
      .select({ id: members.id, fullName: members.fullName, email: members.email })
      .from(members)
      .orderBy(asc(members.fullName)),
  );
}
