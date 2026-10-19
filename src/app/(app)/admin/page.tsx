import type { Metadata } from "next";
import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { can, canAnywhere } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listCycles } from "@/server/dal/cycles";
import { listMembers } from "@/server/dal/members";
import { listOrg } from "@/server/dal/org";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminOverview() {
  const actor = await requireAdmin();
  const [members, cycles, org] = await Promise.all([
    canAnywhere(actor, "members.read") ? listMembers(actor) : Promise.resolve([]),
    listCycles(actor),
    listOrg(actor),
  ]);
  const active = cycles.find((c) => c.status === "active");
  const deptCount = org.reduce((n, p) => n + p.departments.filter((d) => d.active).length, 0);
  const unassigned = members.filter(
    (m) => m.status !== "revoked" && m.status !== "alumni" && m.departments.length === 0,
  );

  const stats = [
    {
      label: "Members",
      value: members.filter((m) => m.status === "active").length,
      hint: "signed in at least once",
      href: "/admin/members?status=active",
    },
    {
      label: "Invited",
      value: members.filter((m) => m.status === "invited").length,
      hint: "haven't signed in yet",
      href: "/admin/members?status=invited",
    },
    {
      label: "FFCS enrolled",
      value: active?.enrolled ?? 0,
      hint: active ? active.name : "no active cycle",
      href: active ? `/admin/cycles/${active.id}` : "/admin/cycles",
    },
    { label: "Departments", value: deptCount, hint: `across ${org.length} pillars`, href: "/admin/departments" },
  ];

  return (
    <div>
      <PageHeader title="State of the club" description="A quick look at who's in and what needs setting up." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} href={s.href}>
            <Card className="h-full transition hover:border-blue">
              <p className="text-sm text-muted">{s.label}</p>
              <p className="mt-1 font-display text-3xl font-extrabold">{s.value}</p>
              <p className="mt-1 text-xs text-muted">{s.hint}</p>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-display font-semibold">Needs attention</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {deptCount === 0 && can(actor, "org.manage") && (
              <li>
                No departments yet.{" "}
                <Link className="text-blue underline" href="/admin/departments">
                  Create them
                </Link>
                .
              </li>
            )}
            {!active && can(actor, "cycles.manage") && (
              <li>
                No active FFCS cycle.{" "}
                <Link className="text-blue underline" href="/admin/cycles">
                  Set one up
                </Link>
                .
              </li>
            )}
            {unassigned.length > 0 && (
              <li>
                {unassigned.length} member{unassigned.length === 1 ? "" : "s"} without a department.
              </li>
            )}
            {members.length <= 1 && can(actor, "members.manage") && (
              <li>
                Roster is empty.{" "}
                <Link className="text-blue underline" href="/admin/members/import">
                  Import members from CSV
                </Link>
                .
              </li>
            )}
            {deptCount > 0 && active && unassigned.length === 0 && members.length > 1 && (
              <li className="text-muted">All set. Nothing needs attention.</li>
            )}
          </ul>
        </Card>
        <Card>
          <h2 className="font-display font-semibold">Coming next</h2>
          <p className="mt-2 text-sm text-muted">
            Weekly course sections, MS Learn modules, assignments and reviews arrive in the next milestone.
          </p>
        </Card>
      </div>
    </div>
  );
}
