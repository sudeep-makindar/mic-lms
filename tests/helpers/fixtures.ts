import { eq } from "drizzle-orm";
import { loadActor } from "@/server/auth/roster";
import type { Db } from "@/server/db";
import { setDbForTests } from "@/server/db";
import { departmentMemberships, departments, memberRoles, members, pillars, user } from "@/server/db/schema";
import { createTestDb } from "./db";

/**
 * A small club: a super admin, a leadership member, a Tech lead, and two
 * regular members (one in Tech, one in Design). Everyone has signed in once.
 */
export async function createClub() {
  const { db: testDb } = await createTestDb();
  const db = testDb as unknown as Db;
  setDbForTests(db);

  const [tech] = await db.select().from(pillars).where(eq(pillars.slug, "technology"));
  const [branding] = await db.select().from(pillars).where(eq(pillars.slug, "branding"));
  const [webDev] = await db
    .insert(departments)
    .values({ pillarId: tech.id, slug: "web-dev", name: "Web Dev" })
    .returning();
  const [design] = await db
    .insert(departments)
    .values({ pillarId: branding.id, slug: "design", name: "Design" })
    .returning();

  async function person(key: string, opts: { signedIn?: boolean } = {}) {
    const email = `${key}.p2024@vitstudent.ac.in`;
    let authUserId: string | null = null;
    if (opts.signedIn !== false) {
      authUserId = `auth-${key}`;
      await db.insert(user).values({ id: authUserId, name: key, email, emailVerified: true });
    }
    const [m] = await db
      .insert(members)
      .values({
        email,
        fullName: `${key[0].toUpperCase()}${key.slice(1)} Test`,
        authUserId,
        status: authUserId ? "active" : "invited",
      })
      .returning();
    return m;
  }

  const superAdmin = await person("super");
  const leader = await person("leader");
  const techLead = await person("techlead");
  const alice = await person("alice");
  const bob = await person("bob");

  await db.insert(memberRoles).values([
    { memberId: superAdmin.id, roleKey: "super_admin" },
    { memberId: leader.id, roleKey: "leadership" },
    { memberId: techLead.id, roleKey: "dept_lead", departmentId: webDev.id },
  ]);
  await db.insert(departmentMemberships).values([
    { memberId: techLead.id, departmentId: webDev.id, isPrimary: true },
    { memberId: alice.id, departmentId: webDev.id, isPrimary: true },
    { memberId: bob.id, departmentId: design.id, isPrimary: true },
  ]);

  const actor = async (m: { authUserId: string | null }) => {
    const a = await loadActor(m.authUserId!, null);
    if (!a) throw new Error("actor not loadable");
    return a;
  };

  return {
    db,
    person,
    depts: { webDev, design },
    people: { superAdmin, leader, techLead, alice, bob },
    actors: {
      superAdmin: await actor(superAdmin),
      leader: await actor(leader),
      techLead: await actor(techLead),
      alice: await actor(alice),
      bob: await actor(bob),
    },
  };
}
