"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Badge, buttonClass, Card, Field, inputClass, Table, td, th } from "@/components/ui";
import { importAction, type ImportState } from "../../actions";

const SAMPLE = `name,email,reg no,department,ffcs
Asha Kumar,asha.k2024@vitstudent.ac.in,24BCE1001,Web Dev,yes
Rahul Menon,rahul.m2024@vitstudent.ac.in,24BCE1002,Design,no`;

export function ImportForm({
  cycles,
  canAssignDepartments,
  canEnroll,
}: {
  cycles: { id: string; name: string }[];
  canAssignDepartments: boolean;
  canEnroll: boolean;
}) {
  const [state, action] = useActionState<ImportState, FormData>(importAction, { stage: "idle" });

  if (state.stage === "preview") {
    const { preview } = state;
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Badge tone="green">{preview.counts.new} new</Badge>
          <Badge tone="neutral">{preview.counts.exists} already on roster</Badge>
          {preview.counts.error > 0 && <Badge tone="danger">{preview.counts.error} with errors (skipped)</Badge>}
          {preview.counts.ffcs > 0 && <Badge tone="orange">{preview.counts.ffcs} to enroll in FFCS</Badge>}
        </div>
        {preview.warnings.map((w) => (
          <p key={w} className="text-sm text-orange-ink">
            {w}
          </p>
        ))}
        <Table>
          <thead>
            <tr>
              <th className={th}>Line</th>
              <th className={th}>Name</th>
              <th className={th}>Email</th>
              <th className={th}>Department</th>
              <th className={th}>FFCS</th>
              <th className={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((r) => (
              <tr key={r.line}>
                <td className={`${td} text-muted`}>{r.line}</td>
                <td className={td}>{r.fullName}</td>
                <td className={td}>{r.email}</td>
                <td className={td}>{r.department ?? <span className="text-muted">—</span>}</td>
                <td className={td}>{r.ffcs ? "Yes" : <span className="text-muted">No</span>}</td>
                <td className={td}>
                  <Badge tone={r.outcome === "new" ? "green" : r.outcome === "error" ? "danger" : "neutral"}>
                    {r.outcome === "new" ? "New" : r.outcome === "error" ? "Error" : "Exists"}
                  </Badge>
                  {r.notes.length > 0 && <div className="mt-1 text-xs text-muted">{r.notes.join("; ")}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
        <form action={action} className="flex gap-2">
          <input type="hidden" name="intent" value="commit" />
          <Submit label="Confirm import" />
          <button type="button" onClick={() => window.location.reload()} className={buttonClass("ghost")}>
            Start over
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="preview" />
          <Field label="CSV file">
            <input name="file" type="file" accept=".csv,text/csv" className="text-sm" />
          </Field>
          <Field label="…or paste rows" hint="Header row required">
            <textarea
              name="csv"
              rows={8}
              className={`${inputClass} h-auto py-2 font-mono text-xs`}
              placeholder={SAMPLE}
            />
          </Field>
          {canEnroll && (
            <Field label="Enroll rows marked FFCS into" hint="Optional">
              <select name="cycleId" className={inputClass} defaultValue={cycles[0]?.id ?? ""}>
                <option value="">Don&apos;t enroll anyone</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {state.stage === "error" && (
            <p role="alert" className="text-sm text-danger">
              {state.error}
            </p>
          )}
          {state.stage === "done" && (
            <p role="status" className="text-sm text-green">
              {state.message}
            </p>
          )}
          <div>
            <Submit label="Preview" />
          </div>
        </form>
      </Card>
      <Card className="h-fit text-sm">
        <h2 className="font-display font-semibold">Columns</h2>
        <ul className="mt-2 flex flex-col gap-1.5 text-muted">
          <li>
            <span className="font-medium text-ink">name</span>, <span className="font-medium text-ink">email</span>:
            required
          </li>
          <li>
            <span className="font-medium text-ink">reg no</span>: optional
          </li>
          <li>
            <span className="font-medium text-ink">department</span>: name of an existing department
            {!canAssignDepartments && " (ignored: only a Super Admin can assign)"}
          </li>
          <li>
            <span className="font-medium text-ink">ffcs</span>: yes / no
          </li>
        </ul>
        <pre className="mt-3 overflow-x-auto rounded-xl bg-surface-2 p-3 text-xs">{SAMPLE}</pre>
      </Card>
    </div>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass("primary")}>
      {pending ? "Working…" : label}
    </button>
  );
}
