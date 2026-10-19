import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, formatDate, inputClass, SectionTitle } from "@/components/ui";
import { can, canAnywhere } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listCycles } from "@/server/dal/cycles";
import { getMember } from "@/server/dal/members";
import { listDepartments } from "@/server/dal/org";
import { listRoles } from "@/server/dal/roles";
import {
  assignDepartmentAction,
  endDepartmentAction,
  enrollAction,
  grantRoleAction,
  revokeRoleAction,
  setEnrollmentStatusAction,
  setEvaluationDepartmentAction,
  setMemberStatusAction,
  setPrimaryDepartmentAction,
  updateMemberAction,
} from "../../actions";
import { CycleStatusBadge, EnrollmentBadge, MemberStatusBadge } from "../../labels";

export const metadata: Metadata = { title: "Member" };

export default async function MemberPage({ params }: PageProps<"/admin/members/[id]">) {
  const actor = await requireAdmin();
  if (!canAnywhere(actor, "members.read")) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [m, depts, roles, cycles] = await Promise.all([
    getMember(actor, id),
    listDepartments(actor),
    listRoles(actor),
    listCycles(actor),
  ]);
  if (!m) notFound();

  const canManage = can(actor, "members.manage");
  const canAssign = can(actor, "departments.assign");
  const canGrant = can(actor, "roles.grant");
  const canEnroll = can(actor, "enrollment.manage");
  const grantable = roles.filter((r) => r.key !== "super_admin" || can(actor, "roles.grant_super"));
  const enrollable = cycles.filter(
    (c) => (c.status === "draft" || c.status === "active") && !m.enrollments.some((e) => e.cycleId === c.id),
  );
  const isSelf = m.id === actor.memberId;
  const path = `/admin/members/${m.id}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/members" className="text-sm text-muted hover:text-ink">
          ← Members
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold tracking-tight">{m.fullName}</h1>
          <MemberStatusBadge status={m.status} />
        </div>
        <p className="mt-1 text-sm text-muted">
          {m.email}
          {m.regNo && ` · ${m.regNo}`} ·{" "}
          {m.claimedAt ? `first signed in ${formatDate(m.claimedAt)}` : "hasn't signed in yet"}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Departments */}
        <Card>
          <SectionTitle hint={!canAssign ? "Only a Super Admin can change departments" : undefined}>
            Departments
          </SectionTitle>
          {m.departments.length === 0 ? (
            <p className="text-sm text-muted">Not in any department yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {m.departments.map((d) => (
                <li key={d.membershipId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{d.name}</span>
                    {d.isPrimary && <Badge tone="blue">Primary</Badge>}
                    <span className="text-xs text-muted">since {formatDate(d.startedAt)}</span>
                  </span>
                  {canAssign && (
                    <span className="flex gap-1">
                      {!d.isPrimary && (
                        <ActionForm
                          action={setPrimaryDepartmentAction.bind(null, m.id, d.membershipId)}
                          submitLabel="Make primary"
                          variant="ghost"
                          size="sm"
                        />
                      )}
                      <ActionForm
                        action={endDepartmentAction.bind(null, m.id, d.membershipId)}
                        submitLabel="Remove"
                        variant="ghost"
                        size="sm"
                        confirm={`Remove ${m.fullName} from ${d.name}? Their history is kept.`}
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canAssign && depts.length > 0 && (
            <ActionForm
              action={assignDepartmentAction.bind(null, m.id)}
              submitLabel="Add to department"
              className="mt-4"
              size="sm"
            >
              <div className="flex flex-wrap items-center gap-3">
                <select name="departmentId" required className={`${inputClass} w-auto`} aria-label="Department">
                  {depts
                    .filter((d) => !m.departments.some((x) => x.id === d.id))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.pillarName})
                      </option>
                    ))}
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="primary" /> Primary
                </label>
              </div>
            </ActionForm>
          )}
        </Card>

        {/* Roles */}
        <Card>
          <SectionTitle>Roles</SectionTitle>
          {m.roles.length === 0 ? (
            <p className="text-sm text-muted">Regular member. No extra roles.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {m.roles.map((r) => (
                <li key={r.grantId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="font-medium">{r.label}</span>
                    {r.departmentName && <span className="text-muted"> · {r.departmentName}</span>}
                    <span className="ml-2 text-xs text-muted">since {formatDate(r.grantedAt)}</span>
                  </span>
                  {canGrant && (r.key !== "super_admin" || can(actor, "roles.grant_super")) && (
                    <ActionForm
                      action={revokeRoleAction.bind(null, m.id, r.grantId)}
                      submitLabel="Remove"
                      variant="ghost"
                      size="sm"
                      confirm={`Remove ${r.label} from ${m.fullName}?`}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {canGrant && (
            <ActionForm action={grantRoleAction.bind(null, m.id)} submitLabel="Grant role" className="mt-4" size="sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Role">
                  <select name="roleKey" required className={inputClass}>
                    {grantable.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Department" hint="Only for Department Lead">
                  <select name="departmentId" className={inputClass} defaultValue="">
                    <option value="">—</option>
                    {depts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Note" hint="Optional. Saved in the audit log">
                <input name="reason" className={inputClass} placeholder="e.g. Board 2026–27" />
              </Field>
            </ActionForm>
          )}
        </Card>

        {/* FFCS */}
        <Card>
          <SectionTitle>FFCS</SectionTitle>
          {m.enrollments.length === 0 ? (
            <p className="text-sm text-muted">Not enrolled in any FFCS cycle.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {m.enrollments.map((e) => {
                const locked = e.cycleStatus === "closed" || e.cycleStatus === "archived";
                return (
                  <li key={e.enrollmentId} className="flex flex-col gap-3 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/cycles/${e.cycleId}`} className="font-medium hover:text-blue">
                        {e.cycleName}
                      </Link>
                      <CycleStatusBadge status={e.cycleStatus} />
                      <EnrollmentBadge status={e.status} />
                    </div>
                    {canEnroll && !locked && (
                      <div className="flex flex-wrap items-end gap-3">
                        {canAssign && (
                          <ActionForm
                            action={setEvaluationDepartmentAction.bind(null, e.enrollmentId, m.id)}
                            submitLabel="Save"
                            variant="secondary"
                            size="sm"
                          >
                            <Field label="Evaluated by">
                              <select
                                name="departmentId"
                                defaultValue={e.evaluationDepartmentId ?? ""}
                                className={`${inputClass} w-auto`}
                              >
                                <option value="">Not set</option>
                                {depts.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          </ActionForm>
                        )}
                        {e.status === "enrolled" ? (
                          <>
                            <ActionForm
                              action={setEnrollmentStatusAction.bind(null, e.enrollmentId, "withdrawn", path)}
                              submitLabel="Withdraw"
                              variant="ghost"
                              size="sm"
                            >
                              <input
                                name="reason"
                                required
                                minLength={3}
                                placeholder="Reason"
                                className={`${inputClass} h-8 w-40`}
                              />
                            </ActionForm>
                            <ActionForm
                              action={setEnrollmentStatusAction.bind(null, e.enrollmentId, "exempt", path)}
                              submitLabel="Mark exempt"
                              variant="ghost"
                              size="sm"
                            >
                              <input
                                name="reason"
                                required
                                minLength={3}
                                placeholder="Reason"
                                className={`${inputClass} h-8 w-40`}
                              />
                            </ActionForm>
                          </>
                        ) : (
                          <ActionForm
                            action={setEnrollmentStatusAction.bind(null, e.enrollmentId, "enrolled", path)}
                            submitLabel="Re-enroll"
                            variant="secondary"
                            size="sm"
                          />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {canEnroll && enrollable.length > 0 && (
            <ActionForm action={enrollAction.bind(null, "")} submitLabel="Enroll" className="mt-4" size="sm">
              <input type="hidden" name="memberId" value={m.id} />
              <select name="cycleId" required className={`${inputClass} w-auto`} aria-label="FFCS cycle">
                {enrollable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </ActionForm>
          )}
        </Card>

        {/* Details & access */}
        {canManage && (
          <Card>
            <SectionTitle>Details &amp; access</SectionTitle>
            <ActionForm
              action={updateMemberAction.bind(null, m.id)}
              submitLabel="Save details"
              variant="secondary"
              size="sm"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Full name">
                  <input name="fullName" defaultValue={m.fullName} required className={inputClass} />
                </Field>
                <Field label="Registration number">
                  <input name="regNo" defaultValue={m.regNo ?? ""} className={inputClass} />
                </Field>
              </div>
            </ActionForm>

            <div className="mt-5 border-t border-line pt-4">
              {isSelf ? (
                <p className="text-sm text-muted">You can&apos;t change your own access.</p>
              ) : m.status === "revoked" || m.status === "alumni" ? (
                <ActionForm
                  action={setMemberStatusAction.bind(null, m.id, "active")}
                  submitLabel="Restore access"
                  variant="secondary"
                  size="sm"
                >
                  {m.statusReason && <p className="text-sm text-muted">Reason given: {m.statusReason}</p>}
                  <input
                    name="reason"
                    required
                    minLength={3}
                    placeholder="Why are you restoring access?"
                    className={inputClass}
                  />
                </ActionForm>
              ) : (
                <ActionForm
                  action={setMemberStatusAction.bind(null, m.id, "revoked")}
                  submitLabel="Remove access"
                  variant="danger"
                  size="sm"
                  confirm={`Remove ${m.fullName}'s access? They'll be signed out right away.`}
                >
                  <p className="text-sm text-muted">
                    Signs them out everywhere and blocks sign-in. Their history is kept.
                  </p>
                  <input
                    name="reason"
                    required
                    minLength={3}
                    placeholder="Reason (saved in the audit log)"
                    className={inputClass}
                  />
                </ActionForm>
              )}
            </div>
          </Card>
        )}
      </div>

      {can(actor, "audit.read") && (
        <Link href={`/admin/audit?entity=members&id=${m.id}`} className="text-sm text-blue hover:underline">
          View this member&apos;s audit history →
        </Link>
      )}
    </div>
  );
}
