import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { parseCsv } from "@/lib/csv";
import { type Actor, assertCan, can } from "@/server/auth/permissions";
import { departmentMemberships, departments, ffcsCycles, ffcsEnrollments, members } from "@/server/db/schema";
import { withMember } from "@/server/db/scoped";
import { UserError } from "./errors";
import { memberInput } from "./members";

// Roster CSV import: preview first, then commit. Idempotent: re-running the
// same file adds nothing new. Keyed on email.

const HEADERS = {
  email: ["email", "mail", "vit email"],
  fullName: ["name", "full name", "full_name", "fullname"],
  regNo: ["reg no", "reg_no", "regno", "registration number", "register number"],
  department: ["department", "dept"],
  ffcs: ["ffcs"],
} as const;

export type ImportRow = {
  line: number;
  email: string;
  fullName: string;
  regNo: string | null;
  department: string | null;
  ffcs: boolean;
  outcome: "new" | "exists" | "error";
  notes: string[];
};

export type ImportPreview = {
  rows: ImportRow[];
  counts: { new: number; exists: number; error: number; ffcs: number };
  warnings: string[];
};

const MAX_ROWS = 1000;

function mapHeaders(header: string[]) {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, " "));
  const find = (names: readonly string[]) => norm.findIndex((h) => names.includes(h));
  const idx = {
    email: find(HEADERS.email),
    fullName: find(HEADERS.fullName),
    regNo: find(HEADERS.regNo),
    department: find(HEADERS.department),
    ffcs: find(HEADERS.ffcs),
  };
  if (idx.email < 0 || idx.fullName < 0) {
    throw new UserError('The first row must be a header with at least "email" and "name" columns.');
  }
  return idx;
}

const truthy = (v: string | undefined) => ["y", "yes", "true", "1", "ffcs"].includes((v ?? "").trim().toLowerCase());

export async function previewImport(
  actor: Actor,
  csvText: string,
  opts: { cycleId?: string | null } = {},
): Promise<ImportPreview> {
  assertCan(actor, "members.manage");
  const table = parseCsv(csvText);
  if (table.length < 2) throw new UserError("The file has no member rows.");
  if (table.length - 1 > MAX_ROWS) throw new UserError(`Import at most ${MAX_ROWS} rows at a time.`);
  const idx = mapHeaders(table[0]);
  const warnings: string[] = [];
  const canAssignDept = can(actor, "departments.assign");
  const canEnroll = can(actor, "enrollment.manage");

  return withMember(actor.memberId, async (tx) => {
    const [existing, depts] = await Promise.all([
      tx.select({ email: members.email, regNo: members.regNo }).from(members),
      tx.select({ id: departments.id, name: departments.name, slug: departments.slug }).from(departments),
    ]);
    const existingEmails = new Set(existing.map((e) => e.email));
    const existingRegNos = new Set(existing.filter((e) => e.regNo).map((e) => e.regNo!));
    const seenEmails = new Set<string>();
    const seenRegNos = new Set<string>();

    const rows: ImportRow[] = table.slice(1).map((cells, i) => {
      const get = (k: keyof typeof idx) => (idx[k] >= 0 ? (cells[idx[k]] ?? "").trim() : "");
      const notes: string[] = [];
      const parsed = memberInput.safeParse({ email: get("email"), fullName: get("fullName"), regNo: get("regNo") });
      const email = get("email").toLowerCase();
      const deptRaw = get("department");
      const row: ImportRow = {
        line: i + 2,
        email,
        fullName: get("fullName"),
        regNo: get("regNo").toUpperCase() || null,
        department: null,
        ffcs: truthy(get("ffcs")),
        outcome: "new",
        notes,
      };

      if (!parsed.success) {
        row.outcome = "error";
        notes.push(...parsed.error.issues.map((x) => x.message));
        return row;
      }
      if (seenEmails.has(email)) {
        row.outcome = "error";
        notes.push("Duplicate email in this file");
        return row;
      }
      seenEmails.add(email);
      if (existingEmails.has(email)) row.outcome = "exists";
      if (row.outcome === "new" && row.regNo) {
        if (existingRegNos.has(row.regNo) || seenRegNos.has(row.regNo)) {
          row.outcome = "error";
          notes.push("Registration number already used");
          return row;
        }
        seenRegNos.add(row.regNo);
      }

      if (deptRaw) {
        const d = depts.find((x) => x.name.toLowerCase() === deptRaw.toLowerCase() || x.slug === deptRaw.toLowerCase());
        if (!d) notes.push(`Unknown department "${deptRaw}"; skipped`);
        else if (!canAssignDept) notes.push("Only a Super Admin can assign departments; skipped");
        else row.department = d.name;
      }
      if (row.ffcs && !opts.cycleId) notes.push("Marked FFCS, but no cycle selected; not enrolled");
      if (row.ffcs && opts.cycleId && !canEnroll) notes.push("You can't enroll members; not enrolled");
      return row;
    });

    if (idx.ffcs >= 0 && !opts.cycleId) warnings.push("Pick a cycle to enroll the rows marked FFCS.");
    return {
      rows,
      warnings,
      counts: {
        new: rows.filter((r) => r.outcome === "new").length,
        exists: rows.filter((r) => r.outcome === "exists").length,
        error: rows.filter((r) => r.outcome === "error").length,
        ffcs: rows.filter((r) => r.outcome !== "error" && r.ffcs && opts.cycleId).length,
      },
    };
  });
}

/** Applies a previewed import in one transaction. Error rows are skipped. */
export async function commitImport(actor: Actor, csvText: string, opts: { cycleId?: string | null } = {}) {
  const preview = await previewImport(actor, csvText, opts);
  const canAssignDept = can(actor, "departments.assign");
  const canEnroll = can(actor, "enrollment.manage") && !!opts.cycleId;

  return withMember(
    actor.memberId,
    async (tx) => {
      if (canEnroll) {
        const [c] = await tx
          .select({ status: ffcsCycles.status })
          .from(ffcsCycles)
          .where(eq(ffcsCycles.id, opts.cycleId!));
        if (!c || c.status === "closed" || c.status === "archived") throw new UserError("That cycle is closed.");
      }
      const depts = await tx.select({ id: departments.id, name: departments.name }).from(departments);
      let added = 0;
      let assigned = 0;
      let enrolled = 0;

      for (const r of preview.rows) {
        if (r.outcome === "error") continue;
        let memberId: string;
        if (r.outcome === "new") {
          const [m] = await tx
            .insert(members)
            .values({ email: r.email, fullName: r.fullName, regNo: r.regNo, invitedBy: actor.memberId })
            .returning({ id: members.id });
          memberId = m.id;
          added++;
        } else {
          const [m] = await tx.select({ id: members.id }).from(members).where(eq(members.email, r.email));
          memberId = m.id;
        }

        if (r.department && canAssignDept) {
          const dept = depts.find((d) => d.name === r.department)!;
          const active = await tx
            .select({ departmentId: departmentMemberships.departmentId })
            .from(departmentMemberships)
            .where(and(eq(departmentMemberships.memberId, memberId), isNull(departmentMemberships.endedAt)));
          if (!active.some((a) => a.departmentId === dept.id)) {
            await tx.insert(departmentMemberships).values({
              memberId,
              departmentId: dept.id,
              isPrimary: active.length === 0,
              assignedBy: actor.memberId,
            });
            assigned++;
          }
        }

        if (r.ffcs && canEnroll) {
          const inserted = await tx
            .insert(ffcsEnrollments)
            .values({ cycleId: opts.cycleId!, memberId, enrolledBy: actor.memberId })
            .onConflictDoNothing()
            .returning({ id: ffcsEnrollments.id });
          enrolled += inserted.length;
        }
      }
      return { added, assigned, enrolled, skipped: preview.counts.error };
    },
    { reason: "CSV roster import" },
  );
}
