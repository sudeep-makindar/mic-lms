import "server-only";
import { Pool } from "@neondatabase/serverless";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;

let instance: Db | undefined;

/**
 * The owner connection. Only `src/server/**` may import this. Member-scoped
 * work must go through `withMember()` so RLS applies; using this directly
 * is reserved for system code (auth hooks, actor loading, scripts).
 */
export function getDb(): Db {
  if (!instance) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    // The WebSocket pool (not the HTTP driver) is required for interactive
    // transactions, which `withMember()` relies on.
    instance = drizzle(new Pool({ connectionString }), { schema }) as unknown as Db;
  }
  return instance;
}

/** Test hook: swap in a PGlite database. */
export function setDbForTests(db: Db) {
  instance = db;
}

export { schema };
