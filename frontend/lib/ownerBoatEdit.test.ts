import assert from "node:assert/strict";
import test from "node:test";

import { ownerBoatEditErrorText, ownerLiveBoatNote, planOwnerBoatEdit } from "./ownerBoatEdit.ts";

test("a live boat is edited as a draft and goes straight to review", () => {
  assert.deepEqual(planOwnerBoatEdit("published", true), { ok: true, live: true, moderationStatus: "submitted" });
  assert.deepEqual(planOwnerBoatEdit("needs_changes", true), { ok: true, live: true, moderationStatus: "submitted" });
  // A boat that was never published stays a draft until the owner submits it.
  assert.deepEqual(planOwnerBoatEdit("draft", false), { ok: true, live: false, moderationStatus: "draft" });
  assert.deepEqual(planOwnerBoatEdit(null, false), { ok: true, live: false, moderationStatus: "draft" });
});

test("a boat under review or archived cannot be edited, with a reason in words", () => {
  for (const status of ["submitted", "under_review", "approved"]) {
    assert.deepEqual(planOwnerBoatEdit(status, true), { ok: false, code: "boat_under_review" });
  }
  assert.deepEqual(planOwnerBoatEdit("archived", false), { ok: false, code: "boat_archived" });
  assert.match(String(ownerBoatEditErrorText("boat_under_review", "ru")), /после ответа администратора/);
  assert.equal(ownerBoatEditErrorText("something_else", "ru"), null);
});

test("the owner of a live boat reads what guests see", () => {
  assert.match(String(ownerLiveBoatNote("published", "ru")), /гости до одобрения увидят прежнюю версию/);
  assert.match(String(ownerLiveBoatNote("submitted", "ru")), /на проверке/);
  assert.match(String(ownerLiveBoatNote("needs_changes", "en")), /rework the changes/);
});
