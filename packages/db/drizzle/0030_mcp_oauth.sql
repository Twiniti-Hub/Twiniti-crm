CREATE TABLE IF NOT EXISTS "mcp_oauth_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id"),
  "hexclave_subject" varchar(255) NOT NULL,
  "client_id" text NOT NULL,
  "client_name" text,
  "redirect_uris" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "mcp_oauth_grants_org_subject_idx"
  ON "mcp_oauth_grants" ("organization_id", "hexclave_subject");

CREATE TABLE IF NOT EXISTS "mcp_oauth_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "grant_id" uuid NOT NULL REFERENCES "mcp_oauth_grants"("id") ON DELETE CASCADE,
  "code_hash" text NOT NULL,
  "code_challenge" text NOT NULL,
  "code_challenge_method" varchar(10) NOT NULL DEFAULT 'S256',
  "redirect_uri" text NOT NULL,
  "resource" text NOT NULL,
  "scopes" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mcp_oauth_codes_hash_idx" ON "mcp_oauth_codes" ("code_hash");

CREATE TABLE IF NOT EXISTS "mcp_oauth_refresh_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "grant_id" uuid NOT NULL REFERENCES "mcp_oauth_grants"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "absolute_expires_at" timestamptz NOT NULL,
  "rotated_from_id" uuid,
  "revoked_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "mcp_oauth_refresh_tokens_hash_idx" ON "mcp_oauth_refresh_tokens" ("token_hash");