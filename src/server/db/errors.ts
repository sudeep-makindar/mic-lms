/** The underlying Postgres error (Drizzle wraps it as `cause`). */
export function pgError(e: unknown): { message: string; code?: string } | null {
  let cur: unknown = e;
  for (let i = 0; i < 5 && cur; i++) {
    const c = cur as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) {
      return { message: String(c.message ?? ""), code: c.code };
    }
    cur = c.cause;
  }
  return null;
}
