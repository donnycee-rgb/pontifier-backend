import crypto from "node:crypto";

export const INVITE_TTL_DAYS = 7;

// A random, URL-safe token. The raw token only ever appears in the invite link.
export function generateInviteToken() {
  return crypto.randomBytes(32).toString("base64url");
}

// Only the hash is stored in the database, so a leaked table cannot be used to accept invites.
export function hashInviteToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function inviteExpiry() {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}
