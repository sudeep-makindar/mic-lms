import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { type Actor, assertCan } from "@/server/auth/permissions";
import { departmentMemberships, departments, pillars } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { UserError } from "./errors";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const departmentInput = z.object({
  name: z.string().trim().min(2, "Enter a department name").max(60),
  pillarId: z.uuid("Choose a pillar"),
});

/** Pillars with their departments. Readable by every signed-in member. */
export async function listOrg(actor: Actor) {
  return withMember(actor.memberId, async (tx) => {
    const [p, d] = await Promise.all([
      tx.select().from(pillars).orderBy(asc(pillars.sort)),
      tx.select().from(departments).orderBy(asc(departments.sort), asc(departments.name)),
    ]);
    return p.map((pillar) => ({ ...pillar, departments: d.filter((x) => x.pillarId === pillar.id) }));
  });
}

export async function listDepartments(actor: Actor, opts: { includeInactive?: boolean } = {}) {
  return withMember(actor.memberId, (tx) =>
    tx
      .select({ id: departments.id, name: departments.name, active: departments.active, pillarName: pillars.name })
      .from(departments)
      .innerJoin(pillars, eq(pillars.id, departments.pillarId))
      .where(opts.includeInactive ? undefined : eq(departments.active, true))
      .orderBy(asc(pillars.sort), asc(departments.name)),
  );
}

export async function createDepartment(actor: Actor, input: z.infer<typeof departmentInput>) {
  assertCan(actor, "org.manage");
  const data = departmentInput.parse(input);
  const slug = slugify(data.name);
  if (!slug) throw new UserError("Use letters or numbers in the name.");
  return withMember(actor.memberId, async (tx) => {
    const [dup] = await tx.select({ id: departments.id }).from(departments).where(eq(departments.slug, slug));
    if (dup) throw new UserError("A department with that name already exists.");
    const [row] = await tx
      .insert(departments)
      .values({ name: data.name, pillarId: data.pillarId, slug })
      .returning({ id: departments.id });
    return row.id;
  });
}

export async function updateDepartment(
  actor: Actor,
  departmentId: string,
  input: { name: string; pillarId: string; active: boolean },
) {
  assertCan(actor, "org.manage");
  const data = departmentInput.extend({ active: z.boolean() }).parse(input);
  await withMember(actor.memberId, (tx) =>
    tx
      .update(departments)
      .set({ name: data.name, pillarId: data.pillarId, active: data.active })
      .where(eq(departments.id, departmentId)),
  );
}

/** Super Admin assigns a member to a department (decided 2026-10-11). */
export async function assignDepartment(
  actor: Actor,
  memberId: string,
  departmentId: string,
  opts: { primary?: boolean } = {},
) {
  assertCan(actor, "departments.assign");
  await withMember(actor.memberId, async (tx) => {
    const [dept] = await tx.select().from(departments).where(eq(departments.id, departmentId));
    if (!dept?.active) throw new UserError("That department isn't active.");
    const active = await tx
      .select()
      .from(departmentMemberships)
      .where(and(eq(departmentMemberships.memberId, memberId), isNull(departmentMemberships.endedAt)));
    if (active.some((m) => m.departmentId === departmentId)) throw new UserError("Already in that department.");

    const makePrimary = opts.primary || active.length === 0;
    if (makePrimary) {
      await tx
        .update(departmentMemberships)
        .set({ isPrimary: false })
        .where(and(eq(departmentMemberships.memberId, memberId), isNull(departmentMemberships.endedAt)));
    }
    await tx
      .insert(departmentMemberships)
      .values({ memberId, departmentId, isPrimary: makePrimary, assignedBy: actor.memberId });
  });
}

export async function setPrimaryDepartment(actor: Actor, membershipId: string) {
  assertCan(actor, "departments.assign");
  await withMember(actor.memberId, async (tx) => {
    const [row] = await tx.select().from(departmentMemberships).where(eq(departmentMemberships.id, membershipId));
    if (!row || row.endedAt) throw new UserError("That membership has ended.");
    await tx
      .update(departmentMemberships)
      .set({ isPrimary: false })
      .where(and(eq(departmentMemberships.memberId, row.memberId), isNull(departmentMemberships.endedAt)));
    await tx.update(departmentMemberships).set({ isPrimary: true }).where(eq(departmentMemberships.id, membershipId));
  });
}

/** Ends (never deletes) a department membership. */
export async function endDepartmentMembership(actor: Actor, membershipId: string, reason?: string) {
  assertCan(actor, "departments.assign");
  await withMember(
    actor.memberId,
    (tx) =>
      tx
        .update(departmentMemberships)
        .set({ endedAt: new Date(), isPrimary: false })
        .where(and(eq(departmentMemberships.id, membershipId), isNull(departmentMemberships.endedAt))),
    { reason },
  );
}
