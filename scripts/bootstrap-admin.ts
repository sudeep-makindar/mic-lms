/**
 * Creates the first Super Admin (or promotes an existing roster member).
 * Run once after the first migration:
 *
 *   npm run bootstrap -- name.x2024@vitstudent.ac.in "Full Name"
 *
 * Runs as the database owner, so it bypasses RLS. It's recorded in the audit
 * log with no actor ("System").
 */
import { config } from "dotenv";

import { Pool } from "@neondatabase/serverless";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { memberRoles, members } from "../src/server/db/schema";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const [emailArg, ...nameParts] = process.argv.slice(2);
  const email = emailArg?.trim().toLowerCase();
  const fullName = nameParts.join(" ").trim();
  if (!email?.endsWith("@vitstudent.ac.in") || !fullName) {
    console.error('Usage: npm run bootstrap -- name.x2024@vitstudent.ac.in "Full Name"');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (put it in .env.local or .env)");

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool);
  try {
    let [m] = await db.select().from(members).where(eq(members.email, email));
    if (!m) {
      [m] = await db.insert(members).values({ email, fullName }).returning();
      console.log(`Added ${email} to the roster.`);
    }
    const [existing] = await db
      .select()
      .from(memberRoles)
      .where(
        and(eq(memberRoles.memberId, m.id), eq(memberRoles.roleKey, "super_admin"), isNull(memberRoles.revokedAt)),
      );
    if (existing) {
      console.log(`${email} is already a Super Admin.`);
    } else {
      await db.insert(memberRoles).values({ memberId: m.id, roleKey: "super_admin", reason: "Bootstrap" });
      console.log(`${email} is now a Super Admin. Sign in with Google to claim the account.`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
