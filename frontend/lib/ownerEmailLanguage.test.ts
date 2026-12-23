// The owner reads booking e-mails in their own language (owner profile), not in the guest's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(new URL("../app/api/request/route.ts", import.meta.url), "utf8");
const cms = readFileSync(new URL("../../cms/src/api/boat/controllers/boat.ts", import.meta.url), "utf8");

test("CMS returns the owner's language with the owner contact", () => {
  assert.match(cms, /op\.preferred_language as owner_language/);
  assert.match(cms, /owner_language: \["en", "ru", "me"\]\.includes/);
});

test("the owner decision e-mail and owner page use the owner's language", () => {
  const call = route.slice(route.indexOf("await notifyOwnerOfBookingRequest({"));
  assert.match(call.slice(0, 400), /locale: ownerLocale,/);
  assert.match(route, /const ownerLocale = ownerContact\?\.owner_language \?\? "en";/);
  assert.match(route, /buildOwnerUrl\(req, ownerToken, ownerContact\?\.owner_language \?\? null\)/);
  // The owner contact is read before the owner link is built.
  assert.ok(route.indexOf("getOwnerContactBySlug(p.boatSlug)") < route.indexOf("buildOwnerUrl(req, ownerToken,"));
});
