-- Invite links: a new member gets a one-time link instead of a password.
-- Only a SHA-256 hash of the token is stored, and it expires.
ALTER TABLE "users"
  ADD COLUMN "invite_token_hash" VARCHAR(64),
  ADD COLUMN "invite_expires_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "users_invite_token_hash_key" ON "users"("invite_token_hash");
