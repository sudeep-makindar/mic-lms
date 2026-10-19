-- Security layer: runtime role, permission helpers, RLS, audit trail, seeds.
-- The app connects as the owner and runs every member request inside a
-- transaction with `SET LOCAL ROLE app_user` + `app.member_id`, so these
-- policies apply. Only system code (auth hooks, migrations) runs as owner.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
GRANT app_user TO CURRENT_USER;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_user;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_user;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Permission helpers (SECURITY DEFINER: they read grant tables without
-- recursing through RLS).
-- ---------------------------------------------------------------------------
CREATE FUNCTION app.current_member_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.member_id', true), '')::uuid
$$;
--> statement-breakpoint
-- True when the current member holds `perm` globally, or scoped to `dept`.
CREATE FUNCTION app.has_perm(perm text, dept uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM member_roles mr
    JOIN role_permissions rp ON rp.role_key = mr.role_key
    JOIN members m ON m.id = mr.member_id
    WHERE mr.member_id = app.current_member_id()
      AND m.status = 'active'
      AND mr.revoked_at IS NULL
      AND rp.permission_key = perm
      AND (mr.department_id IS NULL OR mr.department_id = dept)
  )
$$;
--> statement-breakpoint
-- Self, a global `members.read` holder, or a scoped holder for any
-- department the target currently belongs to.
CREATE FUNCTION app.can_read_member(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT target = app.current_member_id()
      OR app.has_perm('members.read')
      OR EXISTS (
        SELECT 1 FROM department_memberships dm
        WHERE dm.member_id = target AND dm.ended_at IS NULL
          AND app.has_perm('members.read', dm.department_id)
      )
$$;
--> statement-breakpoint
CREATE FUNCTION app.is_super_admin(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM member_roles
    WHERE member_id = target AND role_key = 'super_admin' AND revoked_at IS NULL
  )
$$;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO app_user;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Grants. No DELETE anywhere: history is ended/revoked, never removed.
-- Better Auth tables (user/session/account/verification) get nothing.
-- ---------------------------------------------------------------------------
GRANT SELECT ON pillars, departments, roles, permissions, role_permissions, ffcs_cycles, audit_log TO app_user;
--> statement-breakpoint
GRANT INSERT, UPDATE ON pillars, departments, ffcs_cycles TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON members, department_memberships, member_roles, ffcs_enrollments TO app_user;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE pillars ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE department_memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE member_roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ffcs_cycles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ffcs_enrollments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY members_select ON members FOR SELECT TO app_user
  USING (app.can_read_member(id));
--> statement-breakpoint
CREATE POLICY members_insert ON members FOR INSERT TO app_user
  WITH CHECK (app.has_perm('members.manage'));
--> statement-breakpoint
-- Only a super admin may change another super admin's roster row.
CREATE POLICY members_update ON members FOR UPDATE TO app_user
  USING (app.has_perm('members.manage') AND (NOT app.is_super_admin(id) OR app.has_perm('roles.grant_super')))
  WITH CHECK (app.has_perm('members.manage'));
--> statement-breakpoint

CREATE POLICY pillars_select ON pillars FOR SELECT TO app_user USING (true);
--> statement-breakpoint
CREATE POLICY pillars_write ON pillars FOR INSERT TO app_user WITH CHECK (app.has_perm('org.manage'));
--> statement-breakpoint
CREATE POLICY pillars_update ON pillars FOR UPDATE TO app_user
  USING (app.has_perm('org.manage')) WITH CHECK (app.has_perm('org.manage'));
--> statement-breakpoint
CREATE POLICY departments_select ON departments FOR SELECT TO app_user USING (true);
--> statement-breakpoint
CREATE POLICY departments_insert ON departments FOR INSERT TO app_user WITH CHECK (app.has_perm('org.manage'));
--> statement-breakpoint
CREATE POLICY departments_update ON departments FOR UPDATE TO app_user
  USING (app.has_perm('org.manage')) WITH CHECK (app.has_perm('org.manage'));
--> statement-breakpoint

CREATE POLICY dept_memberships_select ON department_memberships FOR SELECT TO app_user
  USING (app.can_read_member(member_id));
--> statement-breakpoint
CREATE POLICY dept_memberships_insert ON department_memberships FOR INSERT TO app_user
  WITH CHECK (app.has_perm('departments.assign'));
--> statement-breakpoint
CREATE POLICY dept_memberships_update ON department_memberships FOR UPDATE TO app_user
  USING (app.has_perm('departments.assign')) WITH CHECK (app.has_perm('departments.assign'));
--> statement-breakpoint

CREATE POLICY roles_select ON roles FOR SELECT TO app_user USING (true);
--> statement-breakpoint
CREATE POLICY permissions_select ON permissions FOR SELECT TO app_user USING (true);
--> statement-breakpoint
CREATE POLICY role_permissions_select ON role_permissions FOR SELECT TO app_user USING (true);
--> statement-breakpoint

CREATE POLICY member_roles_select ON member_roles FOR SELECT TO app_user
  USING (app.has_perm('roles.grant') OR app.can_read_member(member_id));
--> statement-breakpoint
CREATE POLICY member_roles_insert ON member_roles FOR INSERT TO app_user
  WITH CHECK (app.has_perm('roles.grant') AND (role_key <> 'super_admin' OR app.has_perm('roles.grant_super')));
--> statement-breakpoint
CREATE POLICY member_roles_update ON member_roles FOR UPDATE TO app_user
  USING (app.has_perm('roles.grant') AND (role_key <> 'super_admin' OR app.has_perm('roles.grant_super')))
  WITH CHECK (app.has_perm('roles.grant') AND (role_key <> 'super_admin' OR app.has_perm('roles.grant_super')));
--> statement-breakpoint

CREATE POLICY cycles_select ON ffcs_cycles FOR SELECT TO app_user USING (true);
--> statement-breakpoint
CREATE POLICY cycles_insert ON ffcs_cycles FOR INSERT TO app_user WITH CHECK (app.has_perm('cycles.manage'));
--> statement-breakpoint
CREATE POLICY cycles_update ON ffcs_cycles FOR UPDATE TO app_user
  USING (app.has_perm('cycles.manage')) WITH CHECK (app.has_perm('cycles.manage'));
--> statement-breakpoint

CREATE POLICY enrollments_select ON ffcs_enrollments FOR SELECT TO app_user
  USING (app.has_perm('enrollment.manage') OR app.can_read_member(member_id));
--> statement-breakpoint
CREATE POLICY enrollments_insert ON ffcs_enrollments FOR INSERT TO app_user
  WITH CHECK (app.has_perm('enrollment.manage'));
--> statement-breakpoint
CREATE POLICY enrollments_update ON ffcs_enrollments FOR UPDATE TO app_user
  USING (app.has_perm('enrollment.manage')) WITH CHECK (app.has_perm('enrollment.manage'));
--> statement-breakpoint

CREATE POLICY audit_select ON audit_log FOR SELECT TO app_user USING (app.has_perm('audit.read'));
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------
-- Department-scoped roles (dept_lead) need a department; others must not have one.
CREATE FUNCTION app.check_role_scope() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE scoped boolean;
BEGIN
  SELECT department_scoped INTO scoped FROM roles WHERE key = NEW.role_key;
  IF scoped AND NEW.department_id IS NULL THEN
    RAISE EXCEPTION 'Role % needs a department', NEW.role_key USING ERRCODE = 'check_violation';
  ELSIF NOT scoped AND NEW.department_id IS NOT NULL THEN
    RAISE EXCEPTION 'Role % is not department-scoped', NEW.role_key USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER member_roles_scope BEFORE INSERT OR UPDATE ON member_roles
  FOR EACH ROW EXECUTE FUNCTION app.check_role_scope();
--> statement-breakpoint

-- Closed/archived cycles are read-only. Closed may only move to archived.
CREATE FUNCTION app.guard_cycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'archived' THEN
    RAISE EXCEPTION 'Archived cycles are read-only' USING ERRCODE = 'check_violation';
  ELSIF OLD.status = 'closed' AND (NEW.status <> 'archived' OR (to_jsonb(NEW) - 'status') <> (to_jsonb(OLD) - 'status')) THEN
    RAISE EXCEPTION 'Closed cycles can only be archived' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ffcs_cycles_guard BEFORE UPDATE ON ffcs_cycles
  FOR EACH ROW EXECUTE FUNCTION app.guard_cycle();
--> statement-breakpoint
CREATE FUNCTION app.guard_enrollment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ffcs_cycles WHERE id = NEW.cycle_id AND status IN ('closed', 'archived')) THEN
    RAISE EXCEPTION 'This cycle is closed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ffcs_enrollments_guard BEFORE INSERT OR UPDATE ON ffcs_enrollments
  FOR EACH ROW EXECUTE FUNCTION app.guard_enrollment();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Audit trail: every change to these tables is recorded, with the acting
-- member (NULL = system) and an optional reason from `app.audit_reason`.
-- ---------------------------------------------------------------------------
CREATE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) = to_jsonb(NEW) THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit_log (actor_member_id, action, entity_type, entity_id, before, after, reason)
  VALUES (
    app.current_member_id(),
    lower(TG_OP),
    TG_TABLE_NAME,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id::text ELSE NEW.id::text END,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END,
    nullif(current_setting('app.audit_reason', true), '')
  );
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_members AFTER INSERT OR UPDATE OR DELETE ON members FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_pillars AFTER INSERT OR UPDATE OR DELETE ON pillars FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_departments AFTER INSERT OR UPDATE OR DELETE ON departments FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_dept_memberships AFTER INSERT OR UPDATE OR DELETE ON department_memberships FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_member_roles AFTER INSERT OR UPDATE OR DELETE ON member_roles FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_cycles AFTER INSERT OR UPDATE OR DELETE ON ffcs_cycles FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint
CREATE TRIGGER audit_enrollments AFTER INSERT OR UPDATE OR DELETE ON ffcs_enrollments FOR EACH ROW EXECUTE FUNCTION app.audit_row();
--> statement-breakpoint

-- The audit log itself can never be edited or deleted, not even by the owner.
CREATE FUNCTION app.audit_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION app.audit_immutable();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Seeds: roles, permissions and the four pillars. Departments are created
-- by the Super Admin in the app.
-- ---------------------------------------------------------------------------
INSERT INTO roles (key, label, description, department_scoped, rank) VALUES
  ('super_admin', 'Super Admin', 'Full control, including departments and other super admins', false, 100),
  ('leadership',  'Club Leadership', 'Runs cycles, enrollment, roles and reporting', false, 80),
  ('dept_lead',   'Department Lead', 'Sees and reviews their own department', true, 60),
  ('board',       'Board Member', 'Board status; no admin powers by default', false, 40),
  ('core',        'Core Member', 'Core status; no admin powers by default', false, 30);
--> statement-breakpoint
INSERT INTO permissions (key, description) VALUES
  ('members.read',       'View member profiles (global or per department)'),
  ('members.manage',     'Add, import and revoke roster members'),
  ('roles.grant',        'Grant and revoke roles other than Super Admin'),
  ('roles.grant_super',  'Grant and revoke Super Admin'),
  ('org.manage',         'Create and edit pillars and departments'),
  ('departments.assign', 'Assign members to departments'),
  ('cycles.manage',      'Create and change FFCS cycles'),
  ('enrollment.manage',  'Enroll and withdraw FFCS members'),
  ('audit.read',         'Read the audit log');
--> statement-breakpoint
INSERT INTO role_permissions (role_key, permission_key)
  SELECT 'super_admin', key FROM permissions;
--> statement-breakpoint
INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('leadership', 'members.read'),
  ('leadership', 'members.manage'),
  ('leadership', 'roles.grant'),
  ('leadership', 'cycles.manage'),
  ('leadership', 'enrollment.manage'),
  ('leadership', 'audit.read'),
  ('dept_lead',  'members.read');
--> statement-breakpoint
INSERT INTO pillars (slug, name, sort) VALUES
  ('technology', 'Technology', 1),
  ('branding', 'Branding', 2),
  ('management', 'Management', 3),
  ('entrepreneurship', 'Entrepreneurship', 4);
