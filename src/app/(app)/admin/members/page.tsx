import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import {
  ButtonLink,
  buttonClass,
  Card,
  EmptyState,
  Field,
  inputClass,
  PageHeader,
  Table,
  td,
  th,
} from "@/components/ui";
import { can, canAnywhere } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listCycles } from "@/server/dal/cycles";
import { listMembers, type MemberFilters } from "@/server/dal/members";
import { listDepartments } from "@/server/dal/org";
import { listRoles } from "@/server/dal/roles";
import { notFound } from "next/navigation";
import { addMemberAction } from "../actions";
import { EnrollmentBadge, MemberStatusBadge } from "../labels";

export const metadata: Metadata = { title: "Members" };

const STATUSES = ["invited", "active", "revoked", "alumni"] as const;
const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function MembersPage({ searchParams }: PageProps<"/admin/members">) {
  const actor = await requireAdmin();
  if (!canAnywhere(actor, "members.read")) notFound();
  const sp = await searchParams;
  const status = one(sp.status);
  const filters: MemberFilters = {
    q: one(sp.q),
    status: STATUSES.find((s) => s === status),
    departmentId: one(sp.dept),
    roleKey: one(sp.role),
    cycleId: one(sp.cycle),
  };

  const [rows, depts, roles, cycles] = await Promise.all([
    listMembers(actor, filters),
    listDepartments(actor, { includeInactive: true }),
    listRoles(actor),
    listCycles(actor),
  ]);
  const canManage = can(actor, "members.manage");
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div>
      <PageHeader
        title="Members"
        description={
          can(actor, "members.read") ? "Everyone on the MIC roster." : "Members of the departments you lead."
        }
        actions={
          canManage && (
            <ButtonLink href="/admin/members/import" variant="secondary">
              Import CSV
            </ButtonLink>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <form className="flex flex-wrap items-end gap-2" role="search">
            <input
              name="q"
              defaultValue={filters.q}
              placeholder="Search name, email, reg no"
              className={`${inputClass} max-w-xs`}
            />
            <select
              name="status"
              defaultValue={filters.status ?? ""}
              className={`${inputClass} w-auto`}
              aria-label="Status"
            >
              <option value="">Any status</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
            <select
              name="dept"
              defaultValue={filters.departmentId ?? ""}
              className={`${inputClass} w-auto`}
              aria-label="Department"
            >
              <option value="">Any department</option>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              name="role"
              defaultValue={filters.roleKey ?? ""}
              className={`${inputClass} w-auto`}
              aria-label="Role"
            >
              <option value="">Any role</option>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
            <select
              name="cycle"
              defaultValue={filters.cycleId ?? ""}
              className={`${inputClass} w-auto`}
              aria-label="FFCS cycle"
            >
              <option value="">FFCS: any</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  FFCS: {c.name}
                </option>
              ))}
            </select>
            <button className={buttonClass("secondary")}>Filter</button>
            {filtered && (
              <Link href="/admin/members" className={buttonClass("ghost")}>
                Clear
              </Link>
            )}
          </form>

          <p className="text-sm text-muted">
            {rows.length} {rows.length === 1 ? "member" : "members"}
          </p>

          {rows.length === 0 ? (
            <EmptyState title={filtered ? "No one matches those filters" : "No members yet"}>
              {canManage && !filtered && "Add people one by one, or import your roster from a CSV."}
            </EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Department</th>
                  <th className={th}>Roles</th>
                  <th className={th}>FFCS</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => {
                  const ffcs =
                    m.ffcs.find((f) => cycles.find((c) => c.id === f.cycleId)?.status === "active") ?? m.ffcs[0];
                  return (
                    <tr key={m.id} className="hover:bg-surface-2/50">
                      <td className={td}>
                        <Link href={`/admin/members/${m.id}`} className="font-medium hover:text-blue">
                          {m.fullName}
                        </Link>
                        <div className="text-xs text-muted">
                          {m.email}
                          {m.regNo && ` · ${m.regNo}`}
                        </div>
                      </td>
                      <td className={td}>
                        {m.departments.length ? (
                          m.departments.map((d) => d.name).join(", ")
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className={td}>
                        {m.roles.length ? (
                          m.roles
                            .map((r) => (r.departmentName ? `${r.label} (${r.departmentName})` : r.label))
                            .join(", ")
                        ) : (
                          <span className="text-muted">Member</span>
                        )}
                      </td>
                      <td className={td}>
                        {ffcs ? (
                          <span title={ffcs.cycleName}>
                            <EnrollmentBadge status={ffcs.status} />
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className={td}>
                        <MemberStatusBadge status={m.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </div>

        {canManage && (
          <Card className="h-fit">
            <h2 className="mb-3 font-display font-semibold">Add a member</h2>
            <ActionForm action={addMemberAction} submitLabel="Add to roster" resetOnSuccess>
              <Field label="Full name">
                <input name="fullName" required className={inputClass} autoComplete="off" />
              </Field>
              <Field label="VIT email" hint="Must end in @vitstudent.ac.in">
                <input
                  name="email"
                  type="email"
                  required
                  className={inputClass}
                  placeholder="name.x2024@vitstudent.ac.in"
                  autoComplete="off"
                />
              </Field>
              <Field label="Registration number" hint="Optional">
                <input name="regNo" className={inputClass} placeholder="24BCE1234" autoComplete="off" />
              </Field>
            </ActionForm>
          </Card>
        )}
      </div>
    </div>
  );
}
