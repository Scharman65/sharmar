import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// ADR-0003 §4.2 / §5.4 (3): the owner gets guest contacts only after the booking fee is paid.
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

test("owner request notification type carries no guest contact fields", () => {
  const src = read(root, "app/lib/ownerNotifications.ts");
  const type = src.slice(src.indexOf("export type OwnerNotificationRequest"), src.indexOf("export type NotificationResult"));
  for (const field of ["clientName", "clientPhone", "clientEmail", "notes"]) {
    assert.doesNotMatch(type, new RegExp(`\\b${field}\\??:`), field);
  }
});

test("booking request route does not pass guest contacts to the owner notification", () => {
  const src = read(root, "app/api/request/route.ts");
  const call = src.slice(src.indexOf("notifyOwnerOfBookingRequest({"), src.indexOf("}, {", src.indexOf("notifyOwnerOfBookingRequest({")));
  assert.ok(call.length > 0);
  assert.doesNotMatch(call, /p\.phone|p\.email|p\.name|p\.message/);
});

test("owner page renders guest name, contacts and notes only when contacts may be shown", () => {
  const src = read(root, "app/[lang]/owner/[token]/page.tsx");
  assert.match(src, /canOwnerSeeGuestContacts\(bookingRequestStatus\)/);
  assert.match(src, /label: c\.customerName, value: textValue\(br\?\.full_name\), visible: showGuestContacts/);
  assert.match(src, /label: c\.customerPhone, value: textValue\(br\?\.phone\), visible: showGuestContacts/);
  assert.match(src, /label: c\.customerEmail, value: textValue\(br\?\.email\), visible: showGuestContacts &&/);
  assert.match(src, /label: c\.notes, value: textValue\(br\?\.notes\), visible: showGuestContacts &&/);
});

test("the unused owner email template with guest contacts is gone", () => {
  const src = read(root, "app/lib/emailTemplates.ts");
  assert.doesNotMatch(src, /ownerDecisionEmail/);
  assert.doesNotMatch(src, /clientPhone/);
});
