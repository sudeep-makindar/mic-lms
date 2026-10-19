import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/server/db";
import { account, session, user, verification } from "@/server/db/schema";
import { ALLOWED_DOMAIN, checkRosterEmail, claimMemberForUser } from "./roster";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(getLazyDb(), { provider: "pg", schema: { user, session, account, verification } }),
  emailAndPassword: { enabled: false },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      // Sent as a hint to Google and enforced against the id token's `hd` claim.
      hd: ALLOWED_DOMAIN,
      prompt: "select_account",
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request re-reads the session row, so deleting
    // sessions on revocation takes effect immediately.
    cookieCache: { enabled: false },
  },
  user: {
    // Gate 1: domain + roster, with a friendly error code for the sign-in page.
    async validateUserInfo({ user: info, source }) {
      if (source.oauth?.providerId !== "google") return { error: "unsupported_provider" };
      if (source.oauth.profile?.email_verified !== true) return { error: "email_not_verified" };
      const check = await checkRosterEmail(String(info.email ?? ""));
      if (!check.ok) return { error: check.error };
    },
  },
  databaseHooks: {
    session: {
      create: {
        // Gate 2: link the Google account to its roster row; refuse otherwise.
        async before(s) {
          if (!(await claimMemberForUser(s.userId))) return false;
        },
      },
    },
  },
  onAPIError: { errorURL: "/sign-in" },
  rateLimit: { enabled: true, window: 60, max: 30 },
  plugins: [nextCookies()],
});

// Defers DATABASE_URL lookup until the first query, so builds don't need it.
function getLazyDb() {
  return new Proxy({} as ReturnType<typeof getDb>, {
    get(_t, prop) {
      const db = getDb() as unknown as Record<PropertyKey, unknown>;
      const value = db[prop];
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(db) : value;
    },
  });
}
