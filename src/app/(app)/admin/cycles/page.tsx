import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, EmptyState, Field, formatDate, inputClass, PageHeader, Table, td, th } from "@/components/ui";
import { can } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listCycles } from "@/server/dal/cycles";
import { createCycleAction } from "../actions";
import { CycleStatusBadge } from "../labels";

export const metadata: Metadata = { title: "FFCS cycles" };

export default async function CyclesPage() {
  const actor = await requireAdmin();
  if (!can(actor, "cycles.manage")) notFound();
  const cycles = await listCycles(actor);

  return (
    <div>
      <PageHeader title="FFCS cycles" description="One cycle per FFCS run. Enrollment and results belong to a cycle." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {cycles.length === 0 ? (
          <EmptyState title="No cycles yet">
            Create the current semester&apos;s cycle to start enrolling FFCS members.
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th className={th}>Cycle</th>
                <th className={th}>Dates</th>
                <th className={th}>Enrolled</th>
                <th className={th}>Pass mark</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {cycles.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2/50">
                  <td className={td}>
                    <Link href={`/admin/cycles/${c.id}`} className="font-medium hover:text-blue">
                      {c.name}
                    </Link>
                  </td>
                  <td className={`${td} text-muted`}>
                    {formatDate(c.startsOn)} – {formatDate(c.endsOn)}
                  </td>
                  <td className={td}>
                    {c.enrolled}
                    {c.exempt > 0 && <span className="text-muted"> (+{c.exempt} exempt)</span>}
                  </td>
                  <td className={td}>{c.passThreshold}/100</td>
                  <td className={td}>
                    <CycleStatusBadge status={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        <Card className="h-fit">
          <h2 className="mb-3 font-display font-semibold">New cycle</h2>
          <ActionForm action={createCycleAction} submitLabel="Create cycle" resetOnSuccess>
            <Field label="Name">
              <input name="name" required className={inputClass} placeholder="Fall 2026" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts">
                <input name="startsOn" type="date" required className={inputClass} />
              </Field>
              <Field label="Ends">
                <input name="endsOn" type="date" required className={inputClass} />
              </Field>
            </div>
            <Field label="Pass mark (out of 100)" hint="Default 50">
              <input name="passThreshold" type="number" min={0} max={100} defaultValue={50} className={inputClass} />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}
