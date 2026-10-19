import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { GoogleSignInButton } from "@/components/auth-buttons";
import { ThemeToggle } from "@/components/theme-toggle";
import { getActor } from "@/server/auth/session";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  not_on_roster: "This VIT account isn't on the MIC member list yet. Ask a club admin to add you.",
  wrong_domain: "Please use your official @vitstudent.ac.in account.",
  access_revoked: "Your access to MIC Learn has ended. Contact the club leadership if this is a mistake.",
  email_not_verified: "Google couldn't confirm this email address.",
  unsupported_provider: "Please sign in with Google using your VIT account.",
};

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  if (await getActor()) redirect("/home");
  const { error } = await searchParams;
  const code = typeof error === "string" ? error : undefined;
  const message = code ? (ERRORS[code] ?? "We couldn't sign you in. Please try again, or contact a club admin.") : null;

  return (
    <main className="relative flex flex-1 items-center justify-center px-4 py-16">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image src="/brand/mic-logo.webp" alt="" width={96} height={68} priority />
          <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight">MIC Learn</h1>
          <p className="mt-2 text-sm text-muted">Microsoft Innovations Club · VIT Chennai</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
          {message && (
            <p role="alert" className="mb-4 rounded-xl bg-orange-soft px-3 py-2.5 text-sm text-orange-ink">
              {message}
            </p>
          )}
          <GoogleSignInButton />
          <p className="mt-4 text-center text-xs text-muted">
            For MIC members only. Sign in with your @vitstudent.ac.in Google account.
          </p>
        </div>
      </div>
    </main>
  );
}
