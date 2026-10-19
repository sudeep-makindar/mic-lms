import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, EmptyState, Field, formatDate, inputClass, Table, td, th } from "@/components/ui";
import { can } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { CYCLE_TRANSITIONS, type CycleStatus, getCycle } from "@/server/dal/cycles";
import { enrollAction, setCycleStatusAction } from "../../actions";
import { CycleStatusBadge, EnrollmentBadge } from "../../labels";

export const metadata: Metadata = { title: "FFCS cycle" };

const MOVE_LABEL: Record<CycleStatus, string> = {
  draft: "Back to draft",
  active: "Make active",
  evaluating: "Start evaluating",
  closed: "Close cycle",
  archived: "Archive",
};
const MOVE_CONFIRM: Partial<Record<CycleStatus, string>> = {
  closed: "Close this cycle? Enrollment becomes read-only and it can't be reopened.",
  archived: "Archive this cycle? It becomes permanently read-only.",
};

export default async function CyclePage({ params }: PageProps<"/admin/cycles/[id]">) {
  const actor = await requireAdmin();
  if (!can(actor, "cycles.manage")) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const cycle = await getCycle(actor, id);
  if (!cycle) notFound();

  const locked = cycle.status === "closed" || cycle.status === "archived";
  const counts = {
    enrolled: cycle.enrollments.filter((e) => e.status === "enrolled").length,
    exempt: cycle.enrollments.filter((e) => e.status === "exempt").length,
    withdrawn: cycle.enrollments.filter((e) => e.status === "withdrawn").length,
    noDept: cycle.enrollments.filter((e) => e.status === "enrolled" && !e.evaluationDepartment).length,
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/cycles" className="text-sm text-muted hover:text-ink">
          ← FFCS cycles
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold tracking-tight">{cycle.name}</h1>
          <CycleStatusBadge status={cycle.status} />
        </div>
        <p className="mt-1 text-sm text-muted">
          {formatDate(cycle.startsOn)} – {formatDate(cycle.endsOn)} · pass mark {cycle.passThreshold}/100
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {CYCLE_TRANSITIONS[cycle.status].map((next) => (
            <ActionForm
              key={next}
              action={setCycleStatusAction.bind(null, cycle.id, next)}
              submitLabel={MOVE_LABEL[next]}
              variant={next === "closed" || next === "archived" ? "danger" : "secondary"}
              size="sm"
              confirm={MOVE_CONFIRM[next]}
            />
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm text-muted">
            {counts.enrolled} enrolled · {counts.exempt} exempt · {counts.withdrawn} withdrawn
            {counts.noDept > 0 && (
              <span className="text-orange-ink"> · {counts.noDept} without an evaluating department</span>
            )}
          </p>
          {cycle.enrollments.length === 0 ? (
            <EmptyState title="No one enrolled yet">
              Paste emails or reg numbers on the right, or use CSV import.
            </EmptyState>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th className={th}>Member</th>
                  <th className={th}>Evaluated by</th>
                  <th className={th}>Since</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {cycle.enrollments.map((e) => (
                  <tr key={e.id} className="hover:bg-surface-2/50">
                    <td className={td}>
                      <Link href={`/admin/members/${e.memberId}`} className="font-medium hover:text-blue">
                        {e.fullName}
                      </Link>
                      <div className="text-xs text-muted">{e.regNo ?? e.email}</div>
                    </td>
                    <td className={td}>{e.evaluationDepartment ?? <span className="text-muted">Not set</span>}</td>
                    <td className={`${td} text-muted`}>{formatDate(e.enrolledAt)}</td>
                    <td className={td}>
                      <EnrollmentBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        {can(actor, "enrollment.manage") && !locked && (
          <Card className="h-fit">
            <h2 className="mb-3 font-display font-semibold">Enroll members</h2>
            <ActionForm action={enrollAction.bind(null, cycle.id)} submitLabel="Enroll" resetOnSuccess>
              <Field label="Emails or registration numbers" hint="One per line, or separated by commas">
                <textarea name="identifiers" rows={6} className={`${inputClass} h-auto py-2`} />
              </Field>
            </ActionForm>
          </Card>
        )}
      </div>
    </div>
  );
}
