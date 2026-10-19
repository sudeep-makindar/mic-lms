import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass, EmptyState, formatDate, inputClass, PageHeader, Table, td, th } from "@/components/ui";
import { can } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { AUDITED_ENTITIES, listAudit } from "@/server/dal/audit";

export const metadata: Metadata = { title: "Audit log" };

const ENTITY_LABEL: Record<string, string> = {
  members: "Member",
  member_roles: "Role",
  department_memberships: "Department membership",
  departments: "Department",
  pillars: "Pillar",
  ffcs_cycles: "FFCS cycle",
  ffcs_enrollments: "FFCS enrollment",
};
const ACTION_LABEL: Record<string, string> = { insert: "Created", update: "Changed", delete: "Deleted" };

/** Shows only the fields that changed. */
function diff(before: unknown, after: unknown) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter(
    (k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]) && k !== "id",
  );
  return keys.map((k) => ({ key: k, from: b[k], to: a[k] }));
}
const show = (v: unknown) =>
  v === null || v === undefined ? "∅" : typeof v === "object" ? JSON.stringify(v) : String(v);

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const actor = await requireAdmin();
  if (!can(actor, "audit.read")) notFound();
  const sp = await searchParams;
  const entity =
    typeof sp.entity === "string" && (AUDITED_ENTITIES as readonly string[]).includes(sp.entity)
      ? sp.entity
      : undefined;
  const entityId = typeof sp.id === "string" ? sp.id : undefined;
  const before = typeof sp.before === "string" ? Number(sp.before) || undefined : undefined;
  const rows = await listAudit(actor, { entityType: entity, entityId, before, limit: 100 });
  const nextBefore = rows.length === 100 ? rows[rows.length - 1].id : null;

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Every change to members, roles, departments and FFCS. Nothing here can be edited or deleted."
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <select name="entity" defaultValue={entity ?? ""} className={`${inputClass} w-auto`} aria-label="What changed">
          <option value="">Everything</option>
          {AUDITED_ENTITIES.map((e) => (
            <option key={e} value={e}>
              {ENTITY_LABEL[e]}
            </option>
          ))}
        </select>
        <button className={buttonClass("secondary")}>Filter</button>
        {(entity || entityId) && (
          <Link href="/admin/audit" className={buttonClass("ghost")}>
            Clear
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <EmptyState title="Nothing recorded yet" />
      ) : (
        <Table>
          <thead>
            <tr>
              <th className={th}>When</th>
              <th className={th}>Who</th>
              <th className={th}>What</th>
              <th className={th}>Changes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} whitespace-nowrap text-muted`}>
                  {formatDate(r.at, { dateStyle: "medium", timeStyle: "short" })}
                </td>
                <td className={td}>{r.actorName ?? <span className="text-muted">System</span>}</td>
                <td className={td}>
                  {ACTION_LABEL[r.action] ?? r.action} {ENTITY_LABEL[r.entityType]?.toLowerCase() ?? r.entityType}
                  {r.reason && <div className="text-xs text-muted">“{r.reason}”</div>}
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {diff(r.before, r.after).map((c) => (
                    <div key={c.key} className="break-all">
                      <span className="text-muted">{c.key}:</span>{" "}
                      {r.action === "insert" ? show(c.to) : `${show(c.from)} → ${show(c.to)}`}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {nextBefore && (
        <div className="mt-4">
          <Link
            href={`/admin/audit?${new URLSearchParams({ ...(entity ? { entity } : {}), ...(entityId ? { id: entityId } : {}), before: String(nextBefore) })}`}
            className={buttonClass("secondary")}
          >
            Older entries
          </Link>
        </div>
      )}
    </div>
  );
}
