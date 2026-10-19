import "server-only";
import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { type Actor, assertCan } from "@/server/auth/permissions";
import { departments, ffcsCycles, ffcsEnrollments, members } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { UserError } from "./errors";

export const cycleInput = z
  .object({
    name: z.string().trim().min(3, "Name the cycle, e.g. Fall 2026").max(60),
    startsOn: z.iso.date("Pick a start date"),
    endsOn: z.iso.date("Pick an end date"),
    passThreshold: z.coerce.number().int().min(0).max(100).default(50),
  })
  .refine((c) => c.endsOn >= c.startsOn, { message: "End date must be after the start date", path: ["endsOn"] });

export type CycleStatus = "draft" | "active" | "evaluating" | "closed" | "archived";

/** Allowed status moves. Closing is one-way; archived is read-only forever. */
export const CYCLE_TRANSITIONS: Record<CycleStatus, CycleStatus[]> = {
  draft: ["active"],
  active: ["evaluating"],
  evaluating: ["active", "closed"],
  closed: ["archived"],
  archived: [],
};

export async function listCycles(actor: Actor) {
  return withMember(actor.memberId, async (tx) => {
    const cycles = await tx.select().from(ffcsCycles).orderBy(desc(ffcsCycles.startsOn));
    const counts = await tx
      .select({ cycleId: ffcsEnrollments.cycleId, status: ffcsEnrollments.status, n: sql<number>`count(*)::int` })
      .from(ffcsEnrollments)
      .groupBy(ffcsEnrollments.cycleId, ffcsEnrollments.status);
    return cycles.map((c) => ({
      ...c,
      enrolled: counts.find((x) => x.cycleId === c.id && x.status === "enrolled")?.n ?? 0,
      exempt: counts.find((x) => x.cycleId === c.id && x.status === "exempt")?.n ?? 0,
      withdrawn: counts.find((x) => x.cycleId === c.id && x.status === "withdrawn")?.n ?? 0,
    }));
  });
}

export async function getCycle(actor: Actor, cycleId: string) {
  return withMember(actor.memberId, async (tx) => {
    const [cycle] = await tx.select().from(ffcsCycles).where(eq(ffcsCycles.id, cycleId));
    if (!cycle) return null;
    const enrollments = await tx
      .select({
        id: ffcsEnrollments.id,
        memberId: members.id,
        fullName: members.fullName,
        email: members.email,
        regNo: members.regNo,
        status: ffcsEnrollments.status,
        evaluationDepartment: departments.name,
        enrolledAt: ffcsEnrollments.enrolledAt,
      })
      .from(ffcsEnrollments)
      .innerJoin(members, eq(members.id, ffcsEnrollments.memberId))
      .leftJoin(departments, eq(departments.id, ffcsEnrollments.evaluationDepartmentId))
      .where(eq(ffcsEnrollments.cycleId, cycleId))
      .orderBy(asc(members.fullName));
    return { ...cycle, enrollments };
  });
}

export async function createCycle(actor: Actor, input: z.input<typeof cycleInput>) {
  assertCan(actor, "cycles.manage");
  const data = cycleInput.parse(input);
  return withMember(actor.memberId, async (tx) => {
    const [dup] = await tx.select({ id: ffcsCycles.id }).from(ffcsCycles).where(eq(ffcsCycles.name, data.name));
    if (dup) throw new UserError("A cycle with that name already exists.");
    const [row] = await tx
      .insert(ffcsCycles)
      .values({ ...data, createdBy: actor.memberId })
      .returning({ id: ffcsCycles.id });
    return row.id;
  });
}

export async function setCycleStatus(actor: Actor, cycleId: string, next: CycleStatus) {
  assertCan(actor, "cycles.manage");
  await withMember(actor.memberId, async (tx) => {
    const [c] = await tx.select().from(ffcsCycles).where(eq(ffcsCycles.id, cycleId));
    if (!c) throw new UserError("Cycle not found.");
    if (!CYCLE_TRANSITIONS[c.status].includes(next)) throw new UserError(`Can't move a ${c.status} cycle to ${next}.`);
    if (next === "active") {
      const [other] = await tx
        .select({ name: ffcsCycles.name })
        .from(ffcsCycles)
        .where(and(eq(ffcsCycles.status, "active"), ne(ffcsCycles.id, cycleId)));
      if (other) throw new UserError(`"${other.name}" is already active. Move it on first.`);
    }
    await tx.update(ffcsCycles).set({ status: next }).where(eq(ffcsCycles.id, cycleId));
  });
}

export type EnrollResult = { enrolled: number; reactivated: number; alreadyEnrolled: number; notFound: string[] };

/**
 * Enroll members by id or by email/reg no (for pasted lists). Withdrawn
 * members are re-enrolled on the same row, so there is never a duplicate.
 */
export async function enrollMembers(
  actor: Actor,
  cycleId: string,
  who: { memberIds?: string[]; identifiers?: string[] },
  opts: { evaluationDepartmentId?: string | null } = {},
): Promise<EnrollResult> {
  assertCan(actor, "enrollment.manage");
  return withMember(actor.memberId, async (tx) => {
    const ids = new Set(who.memberIds ?? []);
    const notFound: string[] = [];
    const wanted = (who.identifiers ?? []).map((s) => s.trim()).filter(Boolean);
    if (wanted.length) {
      const lower = wanted.map((s) => s.toLowerCase());
      const upper = wanted.map((s) => s.toUpperCase());
      const found = await tx
        .select({ id: members.id, email: members.email, regNo: members.regNo })
        .from(members)
        .where(or(inArray(members.email, lower), inArray(members.regNo, upper)));
      for (const w of wanted) {
        const hit = found.find((f) => f.email === w.toLowerCase() || f.regNo === w.toUpperCase());
        if (hit) ids.add(hit.id);
        else notFound.push(w);
      }
    }
    const result: EnrollResult = { enrolled: 0, reactivated: 0, alreadyEnrolled: 0, notFound };
    if (ids.size === 0) return result;

    const existing = await tx
      .select()
      .from(ffcsEnrollments)
      .where(and(eq(ffcsEnrollments.cycleId, cycleId), inArray(ffcsEnrollments.memberId, [...ids])));

    for (const memberId of ids) {
      const row = existing.find((e) => e.memberId === memberId);
      if (!row) {
        await tx.insert(ffcsEnrollments).values({
          cycleId,
          memberId,
          enrolledBy: actor.memberId,
          evaluationDepartmentId: opts.evaluationDepartmentId ?? null,
        });
        result.enrolled++;
      } else if (row.status === "withdrawn") {
        await tx
          .update(ffcsEnrollments)
          .set({ status: "enrolled", withdrawnAt: null, enrolledAt: new Date(), enrolledBy: actor.memberId })
          .where(eq(ffcsEnrollments.id, row.id));
        result.reactivated++;
      } else {
        result.alreadyEnrolled++;
      }
    }
    return result;
  });
}

export async function setEnrollmentStatus(
  actor: Actor,
  enrollmentId: string,
  status: "enrolled" | "withdrawn" | "exempt",
  reason: string,
) {
  assertCan(actor, "enrollment.manage");
  if (status !== "enrolled" && reason.trim().length < 3) throw new UserError("Give a short reason.");
  await withMember(
    actor.memberId,
    (tx) =>
      tx
        .update(ffcsEnrollments)
        .set({ status, reason: reason.trim() || null, withdrawnAt: status === "withdrawn" ? new Date() : null })
        .where(eq(ffcsEnrollments.id, enrollmentId)),
    { reason },
  );
}

/** Which department evaluates this FFCS member (set by the Super Admin). */
export async function setEvaluationDepartment(actor: Actor, enrollmentId: string, departmentId: string | null) {
  assertCan(actor, "enrollment.manage");
  assertCan(actor, "departments.assign");
  await withMember(actor.memberId, (tx) =>
    tx
      .update(ffcsEnrollments)
      .set({ evaluationDepartmentId: departmentId })
      .where(eq(ffcsEnrollments.id, enrollmentId)),
  );
}
