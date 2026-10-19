import "server-only";
import { sql } from "drizzle-orm";
import { getDb, type Tx } from ".";

/**
 * Runs `fn` in a transaction as the `app_user` role with `app.member_id`
 * set, so every row-level security policy applies. `reason` is recorded on
 * each audit row written inside the transaction.
 */
export async function withMember<T>(
  memberId: string,
  fn: (tx: Tx) => Promise<T>,
  opts: { reason?: string } = {},
): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.member_id', ${memberId}, true), set_config('app.audit_reason', ${opts.reason ?? ""}, true)`,
    );
    await tx.execute(sql`set local role app_user`);
    return fn(tx);
  });
}
