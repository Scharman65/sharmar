import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Calendar feed URLs end up in calendar apps, proxies and logs, so they must NOT carry the
 * owner's login JWT. The feed token is "<userId>.<hmac>" signed with OWNER_CALENDAR_FEED_SECRET
 * (use createOwnerCalendarFeedToken to build it). Rotating the secret revokes all feed links.
 */
function calendarSecret(): string {
  return String(process.env.OWNER_CALENDAR_FEED_SECRET || "").trim();
}

function signUserId(userId: number, secret: string): string {
  return createHmac("sha256", secret).update(`owner-calendar:v1:${userId}`).digest("base64url");
}

export function createOwnerCalendarFeedToken(userId: number): string | null {
  const secret = calendarSecret();
  if (!secret || !Number.isSafeInteger(userId) || userId <= 0) return null;
  return `${userId}.${signUserId(userId, secret)}`;
}

export function verifyOwnerCalendarFeedToken(token: string): number | null {
  const secret = calendarSecret();
  if (!secret) return null;
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{20,100})$/.exec(token);
  if (!match) return null;
  const userId = Number(match[1]);
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;
  const expected = Buffer.from(signUserId(userId, secret));
  const got = Buffer.from(match[2]);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return userId;
}

