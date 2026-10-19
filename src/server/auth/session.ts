import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { type Actor, hasAdminAccess } from "./permissions";
import { loadActor } from "./roster";

/** The current member with live grants, once per request. Null if signed out or no longer allowed. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  return loadActor(s.user.id, s.user.image ?? null);
});

export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/sign-in");
  return actor;
}

/** For admin pages: members without any admin permission get a 404, not a hint. */
export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (!hasAdminAccess(actor)) notFound();
  return actor;
}
