import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createOwnerCalendarFeedToken, verifyOwnerCalendarFeedToken } from "../auth/ownerCalendarFeed.ts";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const cmsRoot = join(root, "..", "cms");
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

test("owner actions require owner rights and a same-origin request", () => {
  const src = read(root, "app/api/owner-actions/[token]/[action]/route.ts");
  assert.match(src, /sameOriginRequest\(req\)/);
  assert.match(src, /authorizeOwnerBookingAction\(req, rawToken\)/);
  assert.doesNotMatch(src, /upstream: parsed/);
  assert.doesNotMatch(src, /customerNotificationPayload,\n\s*result: parsed/);
});

test("booking request issues a separate secret owner token and never returns the owner link", () => {
  const src = read(root, "app/api/request/route.ts");
  assert.match(src, /owner_token_hash: ownerTokenHash/);
  assert.match(src, /buildOwnerUrl\(req, ownerToken[,)]/);
  assert.doesNotMatch(src, /buildOwnerUrl\(req, publicToken\)/);
  assert.doesNotMatch(src, /token: publicToken,\n\s*ownerUrl,/);
});

test("owner page resolves the secret owner token instead of trusting the public token", () => {
  const src = read(root, "app/[lang]/owner/[token]/page.tsx");
  assert.match(src, /resolvePublicTokenFromOwnerToken\(token\)/);
});

test("CMS booking creation, holds and owner boat listing are not public", () => {
  const booking = read(cmsRoot, "src/api/booking-request/controllers/booking-request.ts");
  for (const handler of ["async create(ctx)", "async idempotentCreate(ctx)", "async requestCreate(ctx)"]) {
    const start = booking.indexOf(handler);
    assert.ok(start >= 0, handler);
    assert.match(booking.slice(start, start + 200), /isInternalSecretAuthorized\(ctx\)/, handler);
  }
  assert.match(read(cmsRoot, "src/api/booking/controllers/hold.ts"), /isInternalSecretAuthorized\(ctx\)/);
  assert.match(read(cmsRoot, "src/api/boat/controllers/owner-boats-by-user.ts"), /isOwnerInternalAuthorized\(ctx\)/);
  assert.match(read(cmsRoot, "src/api/booking/controllers/owner-blackouts.ts"), /owner_token_hash = \?/);
});

test("owner calendar feed tokens are signed and do not contain a login JWT", () => {
  process.env.OWNER_CALENDAR_FEED_SECRET = "calendar-test-secret";
  const token = createOwnerCalendarFeedToken(42);
  assert.ok(token);
  assert.equal(verifyOwnerCalendarFeedToken(token!), 42);
  assert.equal(verifyOwnerCalendarFeedToken(token!.replace(/^42\./, "43.")), null);
  assert.equal(verifyOwnerCalendarFeedToken("eyJhbGciOiJIUzI1NiJ9.e30.sig"), null);
  delete process.env.OWNER_CALENDAR_FEED_SECRET;
  assert.equal(verifyOwnerCalendarFeedToken(token!), null);
});
