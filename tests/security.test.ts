import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { ForbiddenError } from "@/server/auth/permissions";
import { checkRosterEmail, claimMemberForUser, loadActor } from "@/server/auth/roster";
import { auditLog, ffcsEnrollments, memberRoles, members, session, user } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { createCycle, enrollMembers, setCycleStatus } from "@/server/dal/cycles";
import { UserError } from "@/server/dal/errors";
import { getMemberHome } from "@/server/dal/home";
import { commitImport, previewImport } from "@/server/dal/import";
import { getMember, listMembers, setMemberStatus } from "@/server/dal/members";
import { assignDepartment } from "@/server/dal/org";
import { grantRole, revokeRole } from "@/server/dal/roles";
import { pgError } from "@/server/db/errors";
import { createClub } from "./helpers/fixtures";

/** Asserts the promise fails with a Postgres error matching `re`. */
async function rejectsPg(p: Promise<unknown>, re: RegExp) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, "expected a database error").not.toBeNull();
  expect(pgError(err)?.message).toMatch(re);
}

let club: Awaited<ReturnType<typeof createClub>>;
beforeEach(async () => {
  club = await createClub();
});

describe("sign-in gate", () => {
  test("rejects other domains and people not on the roster", async () => {
    expect(await checkRosterEmail("someone@gmail.com")).toEqual({ ok: false, error: "wrong_domain" });
    expect(await checkRosterEmail("stranger.p2024@vitstudent.ac.in")).toEqual({ ok: false, error: "not_on_roster" });
    expect(await checkRosterEmail("ALICE.p2024@VITSTUDENT.ac.in")).toEqual({ ok: true });
  });

  test("first sign-in claims the invited roster row and activates it", async () => {
    const carol = await club.person("carol", { signedIn: false });
    await club.db.insert(user).values({ id: "auth-carol", name: "Carol", email: carol.email, emailVerified: true });
    expect(await claimMemberForUser("auth-carol")).toBe(true);
    const [row] = await club.db.select().from(members).where(eq(members.id, carol.id));
    expect(row.status).toBe("active");
    expect(row.authUserId).toBe("auth-carol");
  });

  test("a roster row can't be claimed by a second Google account", async () => {
    const carol = await club.person("carol", { signedIn: false });
    await club.db.insert(user).values({ id: "auth-old", name: "Carol", email: "old@vitstudent.ac.in" });
    await club.db.update(members).set({ authUserId: "auth-old", status: "active" }).where(eq(members.id, carol.id));
    await club.db.insert(user).values({ id: "auth-new", name: "Carol", email: carol.email });
    expect(await claimMemberForUser("auth-new")).toBe(false);
  });

  test("revoking access blocks sign-in, ends sessions and drops the actor", async () => {
    const { alice } = club.people;
    await club.db.insert(session).values({
      id: "s1",
      token: "t1",
      userId: alice.authUserId!,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await setMemberStatus(club.actors.leader, alice.id, "revoked", "Left the club");
    expect(await club.db.select().from(session).where(eq(session.userId, alice.authUserId!))).toHaveLength(0);
    expect(await loadActor(alice.authUserId!, null)).toBeNull();
    expect(await claimMemberForUser(alice.authUserId!)).toBe(false);
    expect(await checkRosterEmail(alice.email)).toEqual({ ok: false, error: "access_revoked" });
  });
});

describe("row-level security", () => {
  test("a regular member can only see their own roster row", async () => {
    const rows = await withMember(club.people.alice.id, (tx) => tx.select().from(members));
    expect(rows.map((r) => r.id)).toEqual([club.people.alice.id]);
  });

  test("a member can't grant themselves a role, even with raw SQL", async () => {
    await rejectsPg(
      withMember(club.people.alice.id, (tx) =>
        tx.insert(memberRoles).values({ memberId: club.people.alice.id, roleKey: "leadership" }),
      ),
      /row-level security/,
    );
  });

  test("a member can't read Better Auth tables (session tokens)", async () => {
    await rejectsPg(
      withMember(club.people.alice.id, (tx) => tx.select().from(session)),
      /permission denied/,
    );
  });

  test("a member can't delete anything", async () => {
    await rejectsPg(
      withMember(club.people.superAdmin.id, (tx) => tx.delete(members).where(eq(members.id, club.people.bob.id))),
      /permission denied/,
    );
  });

  test("a department lead sees only their department's members", async () => {
    const rows = await listMembers(club.actors.techLead);
    expect(rows.map((r) => r.email).sort()).toEqual([club.people.alice.email, club.people.techLead.email].sort());
    expect(await getMember(club.actors.techLead, club.people.bob.id)).toBeNull();
  });

  test("leadership sees everyone", async () => {
    expect(await listMembers(club.actors.leader)).toHaveLength(5);
  });

  test("regular members can't list members at all", async () => {
    await expect(listMembers(club.actors.alice)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("roles", () => {
  test("leadership can't grant Super Admin (DAL and RLS)", async () => {
    await expect(grantRole(club.actors.leader, club.people.alice.id, "super_admin", null)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await rejectsPg(
      withMember(club.people.leader.id, (tx) =>
        tx.insert(memberRoles).values({ memberId: club.people.leader.id, roleKey: "super_admin" }),
      ),
      /row-level security/,
    );
  });

  test("leadership can't revoke a Super Admin's access", async () => {
    await expect(
      setMemberStatus(club.actors.leader, club.people.superAdmin.id, "revoked", "test"),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  test("department lead needs a department", async () => {
    await expect(grantRole(club.actors.leader, club.people.bob.id, "dept_lead", null)).rejects.toBeInstanceOf(
      UserError,
    );
    await rejectsPg(
      club.db.insert(memberRoles).values({ memberId: club.people.bob.id, roleKey: "dept_lead" }),
      /needs a department/,
    );
  });

  test("granting is audited with the acting member and reason", async () => {
    await grantRole(club.actors.leader, club.people.bob.id, "core", null, "Core team 2026");
    const [entry] = await club.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "member_roles"))
      .orderBy(sql`${auditLog.id} desc`)
      .limit(1);
    expect(entry.actorMemberId).toBe(club.people.leader.id);
    expect(entry.action).toBe("insert");
    expect(entry.reason).toBe("Core team 2026");
  });

  test("the last Super Admin can't be removed", async () => {
    const [grant] = await club.db.select().from(memberRoles).where(eq(memberRoles.roleKey, "super_admin"));
    await expect(revokeRole(club.actors.superAdmin, grant.id, "oops")).rejects.toThrow(/last Super Admin/);
  });
});

describe("departments", () => {
  test("only a Super Admin assigns departments", async () => {
    await expect(assignDepartment(club.actors.leader, club.people.bob.id, club.depts.webDev.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await assignDepartment(club.actors.superAdmin, club.people.bob.id, club.depts.webDev.id);
    const m = await getMember(club.actors.superAdmin, club.people.bob.id);
    expect(m?.departments.map((d) => d.name).sort()).toEqual(["Design", "Web Dev"]);
  });
});

describe("audit log", () => {
  test("is append-only, even for the owner", async () => {
    await grantRole(club.actors.leader, club.people.bob.id, "core", null);
    await rejectsPg(club.db.update(auditLog).set({ action: "x" }), /append-only/);
    await rejectsPg(club.db.delete(auditLog), /append-only/);
  });

  test("members can't read it", async () => {
    const rows = await withMember(club.people.alice.id, (tx) => tx.select().from(auditLog));
    expect(rows).toHaveLength(0);
  });
});

describe("FFCS cycles", () => {
  test("enrollment is unique per cycle and closed cycles are read-only", async () => {
    const leader = club.actors.leader;
    const cycleId = await createCycle(leader, { name: "Fall 2026", startsOn: "2026-08-01", endsOn: "2026-12-15" });
    const first = await enrollMembers(leader, cycleId, { identifiers: [club.people.alice.email, "nobody@x.com"] });
    expect(first).toMatchObject({ enrolled: 1, notFound: ["nobody@x.com"] });
    const again = await enrollMembers(leader, cycleId, { memberIds: [club.people.alice.id] });
    expect(again).toMatchObject({ enrolled: 0, alreadyEnrolled: 1 });

    await setCycleStatus(leader, cycleId, "active");
    await setCycleStatus(leader, cycleId, "evaluating");
    await setCycleStatus(leader, cycleId, "closed");
    await rejectsPg(enrollMembers(leader, cycleId, { memberIds: [club.people.bob.id] }), /closed/);
    await expect(setCycleStatus(leader, cycleId, "active")).rejects.toBeInstanceOf(UserError);
    expect(await club.db.select().from(ffcsEnrollments)).toHaveLength(1);
  });

  test("a member's home shows only their own data", async () => {
    const cycleId = await createCycle(club.actors.leader, {
      name: "Fall 2026",
      startsOn: "2026-08-01",
      endsOn: "2026-12-15",
    });
    await setCycleStatus(club.actors.leader, cycleId, "active");
    await enrollMembers(club.actors.leader, cycleId, { memberIds: [club.people.alice.id] });
    expect(await getMemberHome(club.actors.alice)).toEqual({
      firstName: "Alice",
      departments: [{ name: "Web Dev", pillar: "Technology", isPrimary: true }],
      ffcs: { cycleName: "Fall 2026", endsOn: "2026-12-15", status: "enrolled" },
    });
    expect((await getMemberHome(club.actors.bob)).ffcs).toBeNull();
  });
});

describe("CSV import", () => {
  const csv = [
    "Name,Email,Reg No,Department,FFCS",
    "Dana Rao,dana.r2024@vitstudent.ac.in,24BCE1001,Web Dev,yes",
    "Eve Iyer,eve.i2024@vitstudent.ac.in,24BCE1002,Design,no",
    "Alice Test,alice.p2024@vitstudent.ac.in,,,yes",
    "Bad Row,bad@gmail.com,,,",
    'Dup "Dana",dana.r2024@vitstudent.ac.in,,,',
  ].join("\n");

  test("previews, commits, and is idempotent", async () => {
    const sa = club.actors.superAdmin;
    const cycleId = await createCycle(sa, { name: "Fall 2026", startsOn: "2026-08-01", endsOn: "2026-12-15" });
    const preview = await previewImport(sa, csv, { cycleId });
    expect(preview.counts).toEqual({ new: 2, exists: 1, error: 2, ffcs: 2 });

    expect(await commitImport(sa, csv, { cycleId })).toEqual({ added: 2, assigned: 2, enrolled: 2, skipped: 2 });
    expect(await commitImport(sa, csv, { cycleId })).toEqual({ added: 0, assigned: 0, enrolled: 0, skipped: 2 });
  });

  test("leadership imports, but department assignment is skipped", async () => {
    const preview = await previewImport(club.actors.leader, csv);
    expect(preview.rows[0].department).toBeNull();
    expect(preview.rows[0].notes.join(" ")).toMatch(/Super Admin/);
  });
});
