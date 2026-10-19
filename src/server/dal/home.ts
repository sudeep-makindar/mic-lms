import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Actor } from "@/server/auth/permissions";
import { departmentMemberships, departments, ffcsCycles, ffcsEnrollments, pillars } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";

/**
 * Member-facing home data. Returns an explicit, member-safe shape: no role
 * internals, evaluation fields or admin-only identifiers.
 */
export type MemberHome = {
  firstName: string;
  departments: { name: string; pillar: string; isPrimary: boolean }[];
  ffcs: { cycleName: string; endsOn: string; status: "enrolled" | "exempt" } | null;
};

export async function getMemberHome(actor: Actor): Promise<MemberHome> {
  return withMember(actor.memberId, async (tx) => {
    const depts = await tx
      .select({ name: departments.name, pillar: pillars.name, isPrimary: departmentMemberships.isPrimary })
      .from(departmentMemberships)
      .innerJoin(departments, eq(departments.id, departmentMemberships.departmentId))
      .innerJoin(pillars, eq(pillars.id, departments.pillarId))
      .where(and(eq(departmentMemberships.memberId, actor.memberId), isNull(departmentMemberships.endedAt)));

    const [ffcs] = await tx
      .select({ cycleName: ffcsCycles.name, endsOn: ffcsCycles.endsOn, status: ffcsEnrollments.status })
      .from(ffcsEnrollments)
      .innerJoin(ffcsCycles, eq(ffcsCycles.id, ffcsEnrollments.cycleId))
      .where(and(eq(ffcsEnrollments.memberId, actor.memberId), eq(ffcsCycles.status, "active")));

    return {
      firstName: actor.fullName.split(/\s+/)[0] ?? actor.fullName,
      departments: depts.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)),
      ffcs: ffcs && ffcs.status !== "withdrawn" ? { ...ffcs, status: ffcs.status } : null,
    };
  });
}
