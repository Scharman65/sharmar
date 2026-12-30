import assert from "node:assert/strict";
import test from "node:test";

import { ownerNotificationText } from "./adminOwnerNotification";

test("admin sees whether the owner was e-mailed after a decision", () => {
  assert.equal(ownerNotificationText("sent", "ru"), "Владельцу отправлено письмо.");
  assert.match(ownerNotificationText("failed", "ru"), /не отправлено/);
  assert.match(ownerNotificationText("skipped:no_owner_email", "en"), /not e-mailed/);
  assert.match(ownerNotificationText("sent", "me"), /poslat/);
  assert.equal(ownerNotificationText(undefined, "ru"), "");
});
