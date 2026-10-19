import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";
import { listCycles } from "@/server/dal/cycles";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import members" };

export default async function ImportPage() {
  const actor = await requireAdmin();
  if (!can(actor, "members.manage")) notFound();
  const cycles = (await listCycles(actor)).filter((c) => c.status === "draft" || c.status === "active");

  return (
    <div>
      <Link href="/admin/members" className="text-sm text-muted hover:text-ink">
        ← Members
      </Link>
      <PageHeader
        title="Import members"
        description="Upload a CSV, check the preview, then confirm. Running the same file twice adds nothing new."
      />
      <ImportForm
        cycles={cycles.map((c) => ({ id: c.id, name: c.name }))}
        canAssignDepartments={can(actor, "departments.assign")}
        canEnroll={can(actor, "enrollment.manage")}
      />
    </div>
  );
}
