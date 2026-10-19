// Core club tables (Milestone 1). Row-level security, helper functions,
// grants and seed data live in the hand-written SQL migration
// `drizzle/0001_security.sql`. Keep both in sync.
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const memberStatus = pgEnum("member_status", ["invited", "active", "revoked", "alumni"]);
export const cycleStatus = pgEnum("cycle_status", ["draft", "active", "evaluating", "closed", "archived"]);
export const enrollmentStatus = pgEnum("enrollment_status", ["enrolled", "withdrawn", "exempt"]);

/**
 * The roster: the only source of "allowed in". A row exists before the
 * person ever signs in, so roles, departments and FFCS enrollment can be
 * set up in advance. `authUserId` is filled when they first sign in.
 */
export const members = pgTable(
  "members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    fullName: text("full_name").notNull(),
    regNo: text("reg_no").unique(),
    status: memberStatus("status").notNull().default("invited"),
    authUserId: text("auth_user_id")
      .unique()
      .references(() => user.id, { onDelete: "set null" }),
    invitedBy: uuid("invited_by"),
    createdAt: createdAt(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    statusReason: text("status_reason"),
  },
  (t) => [
    check("members_email_lower", sql`${t.email} = lower(${t.email})`),
    check("members_email_domain", sql`${t.email} like '%@vitstudent.ac.in'`),
  ],
);

export const pillars = pgTable("pillars", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const departments = pgTable(
  "departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pillarId: uuid("pillar_id")
      .notNull()
      .references(() => pillars.id),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("departments_pillar_idx").on(t.pillarId)],
);

/** History-preserving: ending a membership sets `endedAt`, never deletes. */
export const departmentMemberships = pgTable(
  "department_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id),
    isPrimary: boolean("is_primary").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    assignedBy: uuid("assigned_by").references(() => members.id),
  },
  (t) => [
    uniqueIndex("dept_membership_active_uq")
      .on(t.memberId, t.departmentId)
      .where(sql`${t.endedAt} is null`),
    uniqueIndex("dept_membership_one_primary_uq")
      .on(t.memberId)
      .where(sql`${t.endedAt} is null and ${t.isPrimary}`),
  ],
);

/** System-seeded catalogue of roles and permissions (see 0001_security.sql). */
export const roles = pgTable("roles", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  description: text("description").notNull(),
  departmentScoped: boolean("department_scoped").notNull().default(false),
  rank: integer("rank").notNull(),
});

export const permissions = pgTable("permissions", {
  key: text("key").primaryKey(),
  description: text("description").notNull(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleKey: text("role_key")
      .notNull()
      .references(() => roles.key),
    permissionKey: text("permission_key")
      .notNull()
      .references(() => permissions.key),
  },
  (t) => [primaryKey({ columns: [t.roleKey, t.permissionKey] })],
);

/**
 * Role grants. Every roster member is implicitly a "member"; only elevated
 * roles get rows. Revoking sets `revokedAt` so tenure history survives.
 */
export const memberRoles = pgTable(
  "member_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id),
    roleKey: text("role_key")
      .notNull()
      .references(() => roles.key),
    departmentId: uuid("department_id").references(() => departments.id),
    grantedBy: uuid("granted_by").references(() => members.id),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => members.id),
    reason: text("reason"),
  },
  (t) => [
    uniqueIndex("member_roles_active_uq")
      .on(t.memberId, t.roleKey, sql`coalesce(${t.departmentId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.revokedAt} is null`),
  ],
);

export const ffcsCycles = pgTable(
  "ffcs_cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    status: cycleStatus("status").notNull().default("draft"),
    passThreshold: integer("pass_threshold").notNull().default(50),
    createdBy: uuid("created_by").references(() => members.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("cycle_dates", sql`${t.endsOn} >= ${t.startsOn}`),
    check("cycle_threshold", sql`${t.passThreshold} between 0 and 100`),
  ],
);

export const ffcsEnrollments = pgTable(
  "ffcs_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => ffcsCycles.id),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id),
    status: enrollmentStatus("status").notNull().default("enrolled"),
    evaluationDepartmentId: uuid("evaluation_department_id").references(() => departments.id),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
    enrolledBy: uuid("enrolled_by").references(() => members.id),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    reason: text("reason"),
  },
  (t) => [uniqueIndex("enrollment_cycle_member_uq").on(t.cycleId, t.memberId)],
);

/** Append-only. Written only by the `app.audit_row()` trigger. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorMemberId: uuid("actor_member_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    reason: text("reason"),
  },
  (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_at_idx").on(t.at)],
);
