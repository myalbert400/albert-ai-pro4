BEGIN;
CREATE TABLE IF NOT EXISTS user_memories(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 memory_key VARCHAR(100) NOT NULL,
 memory_value TEXT NOT NULL CHECK(length(memory_value)<=12000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,user_id,memory_key)
);
CREATE INDEX IF NOT EXISTS user_memories_owner_idx ON user_memories(tenant_id,user_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS email_verification_tokens(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash CHAR(64) NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS team_invitations(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 email VARCHAR(320) NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE,
 invited_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at TIMESTAMPTZ NOT NULL, accepted_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_invites_tenant_idx ON team_invitations(tenant_id,created_at DESC);
COMMIT;
