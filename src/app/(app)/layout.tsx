import Image from "next/image";
import Link from "next/link";
import { SignOutButton } from "@/components/auth-buttons";
import { ThemeToggle } from "@/components/theme-toggle";
import { hasAdminAccess } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await requireActor();
  const isAdmin = hasAdminAccess(actor);

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link href="/home" className="flex items-center gap-2">
            <Image src="/brand/mic-logo.webp" alt="" width={34} height={24} />
            <span className="font-display font-bold tracking-tight">MIC Learn</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Link href="/home" className="rounded-lg px-3 py-1.5 text-muted hover:bg-surface-2 hover:text-ink">
              Home
            </Link>
            {isAdmin && (
              <Link href="/admin" className="rounded-lg px-3 py-1.5 text-muted hover:bg-surface-2 hover:text-ink">
                Admin
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <span className="hidden text-sm text-muted sm:inline" title={actor.email}>
              {actor.fullName}
            </span>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}
