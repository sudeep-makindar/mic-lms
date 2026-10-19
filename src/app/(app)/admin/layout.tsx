import Link from "next/link";
import { canAnywhere, type PermissionKey } from "@/server/auth/permissions";
import { requireAdmin } from "@/server/auth/session";

const NAV: { href: string; label: string; perm: PermissionKey }[] = [
  { href: "/admin/members", label: "Members", perm: "members.read" },
  { href: "/admin/departments", label: "Departments", perm: "members.read" },
  { href: "/admin/cycles", label: "FFCS cycles", perm: "cycles.manage" },
  { href: "/admin/audit", label: "Audit log", perm: "audit.read" },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const actor = await requireAdmin();
  const items = NAV.filter((n) => canAnywhere(actor, n.perm));

  return (
    <div className="flex flex-col gap-6">
      <nav className="-mx-1 flex gap-1 overflow-x-auto border-b border-line pb-px text-sm" aria-label="Admin">
        <Link href="/admin" className="rounded-t-lg px-3 py-2 text-muted hover:text-ink">
          Overview
        </Link>
        {items.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded-t-lg px-3 py-2 whitespace-nowrap text-muted hover:text-ink"
          >
            {n.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
