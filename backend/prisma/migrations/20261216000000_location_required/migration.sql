-- Emergency alerts always share the survivor's location. Accounts that had switched
-- location sharing off are switched back on; the API no longer accepts turning it off.
UPDATE "User" SET "privacy_share_location" = true WHERE "privacy_share_location" = false;
