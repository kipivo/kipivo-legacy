UPDATE "auth_oauth_client"
SET "scopes" = ARRAY['openid', 'profile', 'email', 'offline_access']::text[]
WHERE "scopes" IS NULL;
