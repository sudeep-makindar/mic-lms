import { config } from "dotenv";

import { defineConfig } from "drizzle-kit";

config({ path: [".env.local", ".env"], quiet: true });

// Migrations run as the database owner (DATABASE_URL_OWNER falls back to DATABASE_URL).
export default defineConfig({
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL_OWNER ?? process.env.DATABASE_URL ?? "" },
  strict: true,
});
