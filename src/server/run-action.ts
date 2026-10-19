import "server-only";
import { ZodError } from "zod";
import { type Actor, ForbiddenError } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { pgError } from "@/server/db/errors";
import { UserError } from "@/server/dal/errors";
import type { ActionState } from "./action-state";

/**
 * Runs a server action body for the signed-in member and turns known
 * failures into a message the form can show. Unknown errors are logged and
 * replaced with a generic message (no internals leak to the browser).
 */
export async function runAction(fn: (actor: Actor) => Promise<string | void>): Promise<ActionState> {
  const actor = await requireActor();
  try {
    const message = await fn(actor);
    return { ok: true, message: message || undefined };
  } catch (e) {
    if (e instanceof UserError || e instanceof ForbiddenError) return { error: e.message };
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Check the form and try again." };
    const pg = pgError(e);
    if (pg?.code === "23505") return { error: "That already exists." };
    if (pg?.code === "23514") return { error: pg.message };
    if (pg?.code === "42501") return { error: "You don't have permission to do that." };
    console.error("[action]", e);
    return { error: "Something went wrong. Please try again." };
  }
}
