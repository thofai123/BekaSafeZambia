-- Row-level security: a second lock inside PostgreSQL behind the API's own checks.
--
-- The API sets three settings at the start of every transaction (backend/src/db.js):
--   beka.role   system | anon | survivor | user | responder | admin | super_admin
--   beka.email  the signed-in person's email
--   beka.dept   their department id
-- "system" is trusted server logic (sign-in flows, staff alerts, background jobs, seeds).
-- A connection that sets nothing gets no rows from these tables.
--
-- FORCE makes the rules apply to the table owner too (the app's own database login).
-- PostgreSQL superusers (for example `sudo -u postgres psql`) are not affected.

CREATE OR REPLACE FUNCTION beka_role() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT coalesce(nullif(current_setting('beka.role', true), ''), 'none') $$;
CREATE OR REPLACE FUNCTION beka_email() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('beka.email', true), '') $$;
CREATE OR REPLACE FUNCTION beka_dept() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('beka.dept', true), '') $$;
CREATE OR REPLACE FUNCTION beka_is_system() RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT beka_role() = 'system' $$;

-- Private survivor records: only the person who wrote them -------------------------------

ALTER TABLE "IncidentLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IncidentLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_owner_only ON "IncidentLog"
  USING (beka_is_system() OR created_by = beka_email())
  WITH CHECK (beka_is_system() OR created_by = beka_email());

ALTER TABLE "EmergencyContact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmergencyContact" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_owner_only ON "EmergencyContact"
  USING (beka_is_system() OR created_by = beka_email())
  WITH CHECK (beka_is_system() OR created_by = beka_email());

-- Notifications: read and changed only by the person they are for; staff and the system create them.
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_read ON "Notification" FOR SELECT
  USING (beka_is_system() OR recipient_email = beka_email());
CREATE POLICY beka_change ON "Notification" FOR UPDATE
  USING (beka_is_system() OR recipient_email = beka_email())
  WITH CHECK (beka_is_system() OR recipient_email = beka_email());
CREATE POLICY beka_remove ON "Notification" FOR DELETE
  USING (beka_is_system() OR recipient_email = beka_email());
CREATE POLICY beka_create ON "Notification" FOR INSERT
  WITH CHECK (beka_is_system() OR beka_role() IN ('responder', 'admin', 'super_admin') OR recipient_email = beka_email());

-- Sign-in and phone codes: server logic, or the person the code belongs to ---------------

ALTER TABLE "TwoFactorCode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TwoFactorCode" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_own_codes ON "TwoFactorCode"
  USING (beka_is_system() OR user_email = beka_email())
  WITH CHECK (beka_is_system() OR user_email = beka_email());

ALTER TABLE "OtpVerification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OtpVerification" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_own_codes ON "OtpVerification"
  USING (beka_is_system() OR created_by = beka_email())
  WITH CHECK (beka_is_system() OR created_by = beka_email());

-- Audit trail: anyone acting adds entries; only a super admin reads; nobody edits or deletes.
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_append ON "AuditLog" FOR INSERT
  WITH CHECK (beka_role() <> 'none');
CREATE POLICY beka_read ON "AuditLog" FOR SELECT
  USING (beka_role() IN ('system', 'super_admin'));
-- No UPDATE or DELETE policy: with row-level security on, those are refused for every role.

-- Cases: the reporter, staff of the handling department (or unrouted cases), super admins --

ALTER TABLE "Case" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Case" FORCE ROW LEVEL SECURITY;
CREATE POLICY beka_read ON "Case" FOR SELECT USING (
  beka_is_system() OR beka_role() = 'super_admin'
  OR created_by = beka_email() OR reporter_email = beka_email()
  OR (beka_role() IN ('admin', 'responder') AND (department_id IS NULL OR department_id = beka_dept()))
);
CREATE POLICY beka_create ON "Case" FOR INSERT WITH CHECK (
  beka_is_system() OR beka_role() IN ('responder', 'admin', 'super_admin') OR created_by = beka_email()
);
CREATE POLICY beka_change ON "Case" FOR UPDATE USING (
  beka_is_system() OR beka_role() = 'super_admin'
  OR created_by = beka_email() OR reporter_email = beka_email()
  OR (beka_role() IN ('admin', 'responder') AND (department_id IS NULL OR department_id = beka_dept()))
) WITH CHECK (
  -- Admins may transfer a case they can see to another department; responders may not.
  beka_is_system() OR beka_role() IN ('super_admin', 'admin')
  OR created_by = beka_email() OR reporter_email = beka_email()
  OR (beka_role() = 'responder' AND (department_id IS NULL OR department_id = beka_dept()))
);
CREATE POLICY beka_remove ON "Case" FOR DELETE USING (
  beka_is_system() OR beka_role() = 'super_admin'
  OR created_by = beka_email()
  OR (beka_role() = 'admin' AND (department_id IS NULL OR department_id = beka_dept()))
);
