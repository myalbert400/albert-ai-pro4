BEGIN;
-- Existing active accounts predate mandatory verification and remain trusted.
UPDATE users SET email_verified_at=now() WHERE status='active' AND email_verified_at IS NULL;
CREATE TABLE IF NOT EXISTS email_verification_tokens (
 id BIGSERIAL PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash CHAR(64) NOT NULL UNIQUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx ON email_verification_tokens(user_id);
CREATE INDEX IF NOT EXISTS email_verification_tokens_expiry_idx ON email_verification_tokens(expires_at);
COMMIT;
