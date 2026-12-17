-- Staff register with their phone number and are approved by the super admin.
CREATE TYPE "StaffStatus" AS ENUM ('phone_unverified', 'pending_approval', 'active', 'rejected');

ALTER TABLE "User"
  ADD COLUMN "login_phone" TEXT,
  ADD COLUMN "staff_status" "StaffStatus",
  ADD COLUMN "requested_role" "StaffRole",
  ADD COLUMN "requested_station" TEXT,
  ADD COLUMN "staff_reviewed_by" TEXT,
  ADD COLUMN "staff_reviewed_at" TIMESTAMP(3),
  ADD COLUMN "staff_review_note" TEXT;

CREATE UNIQUE INDEX "User_login_phone_key" ON "User"("login_phone");
CREATE INDEX "User_staff_status_idx" ON "User"("staff_status");
