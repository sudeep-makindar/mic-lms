import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/server/db";
import { memberRoles, members, rolePermissions, session, user } from "@/server/db/schema";
import type { Actor } from "./permissions";

// System-level roster operations. These run as the owner (no RLS) and are
// called only by the auth layer, never with member-supplied ids.

export const ALLOWED_DOMAIN = "vitstudent.ac.in";

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isAllowedDomain(email: string) {
  return normalizeEmail(email).endsWith(`@${ALLOWED_DOMAIN}`);
}

export type RosterCheck = { ok: true } | { ok: false; error: "wrong_domain" | "not_on_roster" | "access_revoked" };

/** Is this email allowed to sign in at all? */
export async function checkRosterEmail(email: string): Promise<RosterCheck> {
  const normalized = normalizeEmail(email);
  if (!isAllowedDomain(normalized)) return { ok: false, error: "wrong_domain" };
  const [m] = await getDb().select({ status: members.status }).from(members).where(eq(members.email, normalized));
  if (!m) return { ok: false, error: "not_on_roster" };
  if (m.status === "revoked" || m.status === "alumni") return { ok: false, error: "access_revoked" };
  return { ok: true };
}

/**
 * Links an auth user to their roster row on sign-in and activates it.
 * Returns false (blocking the session) if they're not allowed in, or if the
 * roster row is already linked to a different Google account.
 */
export async function claimMemberForUser(authUserId: string): Promise<boolean> {
  const db = getDb();
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, authUserId));
  if (!u) return false;
  const email = normalizeEmail(u.email);
  if (!isAllowedDomain(email)) return false;

  const [m] = await db.select().from(members).where(eq(members.email, email));
  if (!m || (m.status !== "invited" && m.status !== "active")) return false;
  if (m.authUserId && m.authUserId !== authUserId) return false;

  if (!m.authUserId || m.status === "invited") {
    await db
      .update(members)
      .set({ authUserId, status: "active", claimedAt: m.claimedAt ?? new Date() })
      .where(eq(members.id, m.id));
  }
  return true;
}

/** Loads the signed-in member with their live grants, or null if not allowed. */
export async function loadActor(authUserId: string, image: string | null): Promise<Actor | null> {
  const db = getDb();
  const [m] = await db.select().from(members).where(eq(members.authUserId, authUserId));
  if (!m || m.status !== "active") return null;

  const roleRows = await db
    .select({ roleKey: memberRoles.roleKey, departmentId: memberRoles.departmentId })
    .from(memberRoles)
    .where(and(eq(memberRoles.memberId, m.id), isNull(memberRoles.revokedAt)));

  const grantRows = await db
    .select({ permission: rolePermissions.permissionKey, departmentId: memberRoles.departmentId })
    .from(memberRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleKey, memberRoles.roleKey))
    .where(and(eq(memberRoles.memberId, m.id), isNull(memberRoles.revokedAt)));

  return { memberId: m.id, email: m.email, fullName: m.fullName, image, roles: roleRows, grants: grantRows };
}

/** Signs a member out everywhere (used when access is revoked). */
export async function revokeSessionsForMember(memberId: string) {
  const db = getDb();
  const [m] = await db.select({ authUserId: members.authUserId }).from(members).where(eq(members.id, memberId));
  if (m?.authUserId) await db.delete(session).where(eq(session.userId, m.authUserId));
}
