import crypto from "crypto";

/**
 * Constant-time string comparison (hashes both sides so lengths never leak).
 */
export function safeEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function headerValue(ctx: any, name: string): string {
  const raw = ctx?.request?.headers?.[name];
  return (Array.isArray(raw) ? String(raw[0] || "") : String(raw || "")).trim();
}

/**
 * Server-to-server calls from the Next.js frontend carry
 * SHARMAR_INTERNAL_NOTIFY_SECRET in the x-sharmar-internal-secret header.
 * Use this for every CMS route that must NOT be callable from the public internet.
 */
export function isInternalSecretAuthorized(ctx: any): boolean {
  const expected = String(process.env.SHARMAR_INTERNAL_NOTIFY_SECRET || "").trim();
  if (!expected) return false;
  const provided =
    headerValue(ctx, "x-sharmar-internal-secret") || headerValue(ctx, "x-internal-notify-secret");
  return safeEqual(provided, expected);
}

export function rejectNotInternal(ctx: any): void {
  ctx.status = 403;
  ctx.set?.("cache-control", "no-store");
  ctx.body = { ok: false, error: "internal_only" };
}

/** sha256 hex of an owner action token (only the hash is stored in the DB). */
export function hashOwnerToken(token: string): string {
  return crypto.createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}
