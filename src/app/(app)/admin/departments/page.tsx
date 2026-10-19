import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, inputClass, PageHeader } from "@/components/ui";
import { can, canAnywhere } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listMembers } from "@/server/dal/members";
import { listOrg } from "@/server/dal/org";
import { createDepartmentAction, updateDepartmentAction } from "../actions";

export const metadata: Metadata = { title: "Departments" };

export default async function DepartmentsPage() {
  const actor = await requireAdmin();
  if (!canAnywhere(actor, "members.read")) notFound();
  const [org, members] = await Promise.all([listOrg(actor), listMembers(actor)]);
  const canEdit = can(actor, "org.manage");
  const countFor = (deptId: string) => members.filter((m) => m.departments.some((d) => d.id === deptId)).length;

  return (
    <div>
      <PageHeader title="Departments" description="Four pillars, each with its own departments." />
      <div className="grid gap-4 md:grid-cols-2">
        {org.map((p) => (
          <Card key={p.id}>
            <h2 className="font-display text-lg font-semibold">{p.name}</h2>
            {p.departments.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No departments yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-line">
                {p.departments.map((d) => (
                  <li key={d.id} className="py-2">
                    {canEdit ? (
                      <details>
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm">
                          <span className="flex items-center gap-2">
                            <span className="font-medium">{d.name}</span>
                            {!d.active && <Badge>Inactive</Badge>}
                          </span>
                          <span className="text-muted">{countFor(d.id)} members · Edit</span>
                        </summary>
                        <ActionForm
                          action={updateDepartmentAction.bind(null, d.id)}
                          submitLabel="Save"
                          size="sm"
                          className="mt-3"
                        >
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Name">
                              <input name="name" defaultValue={d.name} required className={inputClass} />
                            </Field>
                            <Field label="Pillar">
                              <select name="pillarId" defaultValue={d.pillarId} className={inputClass}>
                                {org.map((x) => (
                                  <option key={x.id} value={x.id}>
                                    {x.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          </div>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" name="active" defaultChecked={d.active} /> Active
                          </label>
                        </ActionForm>
                      </details>
                    ) : (
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">{d.name}</span>
                        <span className="text-muted">{countFor(d.id)} members</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>

      {canEdit && (
        <Card className="mt-6 max-w-xl">
          <h2 className="mb-3 font-display font-semibold">New department</h2>
          <ActionForm action={createDepartmentAction} submitLabel="Create department" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <input name="name" required className={inputClass} placeholder="e.g. Web Development" />
              </Field>
              <Field label="Pillar">
                <select name="pillarId" required className={inputClass}>
                  {org.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
