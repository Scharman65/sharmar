import assert from "node:assert/strict";
import test from "node:test";

import { ownerCanSubmitForReview } from "./ownerContactVerification";

test("with a WhatsApp code service the owner needs email and WhatsApp before review", () => {
  assert.deepEqual(ownerCanSubmitForReview({ email_verified: false, whatsapp_verified: true }, true), { ok: false, code: "owner_email_not_verified" });
  assert.deepEqual(ownerCanSubmitForReview({ email_verified: true, whatsapp_verified: false }, true), { ok: false, code: "owner_whatsapp_not_verified" });
  assert.deepEqual(ownerCanSubmitForReview({ email_verified: true, whatsapp_verified: true }, true), { ok: true });
});

test("without a code service the admin confirms WhatsApp, so email is enough to submit", () => {
  assert.deepEqual(ownerCanSubmitForReview({ email_verified: true, whatsapp_verified: false }, false), { ok: true });
  assert.deepEqual(ownerCanSubmitForReview({ email_verified: false, whatsapp_verified: false }, false), { ok: false, code: "owner_email_not_verified" });
  assert.deepEqual(ownerCanSubmitForReview(null, false), { ok: false, code: "owner_email_not_verified" });
});
