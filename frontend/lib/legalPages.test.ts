import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Paths start at the repository root, whichever folder the tests are run from.
const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const read = (path: string) => readFileSync(resolve(REPO_ROOT, path), "utf8");

test("privacy page exists in en/ru/me, names the controller and the contact, and is linked in the footer", () => {
  const page = read("frontend/app/[lang]/privacy/page.tsx");
  assert.match(page, /const CONTROLLER = "ORNOVA WELLNESS DOO";/);
  assert.match(page, /const CONTACT = "support@sharmar\.me";/);
  for (const lang of ["en:", "ru:", "me:"]) assert.ok(page.includes(`  ${lang} {`), lang);
  assert.ok(!/stripe|twilio|google analytics/i.test(page), "only providers the site really uses");
  assert.match(read("frontend/app/[lang]/layout.tsx"), /href=\{`\/\$\{lang\}\/privacy`\}/);
});

test("cancellation policy and terms follow the approved rules", () => {
  const policy = read("frontend/app/[lang]/cancellation-policy/page.tsx");
  assert.match(policy, /комиссия Sharmar не возвращается/);
  assert.match(policy, /Within 30 days after payment/);
  assert.equal((policy.match(/ORNOVA WELLNESS DOO/g) || []).length, 3);
  assert.ok(!policy.includes("DOO ORNOVA"), "same company name as on the support page");
  const terms = read("frontend/app/[lang]/terms/page.tsx");
  assert.ok(!terms.includes("только после подтверждения владельцем"), "a booking is confirmed by the paid fee");
  assert.match(terms, /merchant of record/);
});
