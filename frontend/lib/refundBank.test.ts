// Fee refund to a bank account (27.12.2026): the guest's form, the site routes and the admin panel.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { REFUND_BANK_TOKEN, feeText, normalizeIban, refundBankCopy, refundBankErrorText, refundBankStateText } from "./refundBank.ts";
import { adminBookingErrorText, eventReasonLabel, messageKindLabel } from "./adminBookings.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");

test("the IBAN check is the same ISO 13616 rule as the CMS", () => {
  assert.equal(normalizeIban("me25 5050 0001 2345 6789 51"), "ME25505000012345678951");
  assert.equal(normalizeIban("DE89 3704 0044 0532 0130 00"), "DE89370400440532013000");
  assert.equal(normalizeIban("GB82 WEST 1234 5698 7654 32"), "GB82WEST12345698765432");
  assert.equal(normalizeIban("DE89370400440532013001"), null);
  assert.equal(normalizeIban("4242 4242 4242 4242"), null);
  assert.equal(normalizeIban(""), null);
  // The CMS file has the same algorithm (the site cannot import CMS code at runtime).
  const cms = readFileSync(join(root, "..", "cms", "src", "api", "payment", "services", "refund-bank.ts"), "utf8");
  for (const line of ['const moved = iban.slice(4) + iban.slice(0, 4);', "rest = (rest * 10 + Number(d)) % 97", "/^[A-Z]{2}\\d{2}[A-Z0-9]{11,30}$/"]) {
    assert.ok(cms.includes(line) && read("lib", "refundBank.ts").includes(line), line);
  }
  assert.ok(REFUND_BANK_TOKEN.test("12.abcdefghijklmnopqrstuvwxyzABCDEF"));
  assert.ok(!REFUND_BANK_TOKEN.test("12.short"));
  assert.equal(feeText(12, "EUR"), "12 EUR");
});

test("texts in three languages, the same keys, and every guest error code explained", () => {
  const keys = (o: object) => Object.keys(o).sort().join(",");
  assert.equal(keys(refundBankCopy("ru")), keys(refundBankCopy("en")));
  assert.equal(keys(refundBankCopy("ru")), keys(refundBankCopy("me")));
  for (const lang of ["ru", "en", "me"] as const) {
    for (const code of ["invalid_iban", "invalid_holder", "confirm_required", "refund_link_used", "refund_link_expired", "refund_link_invalid"]) {
      assert.notEqual(refundBankErrorText(code, lang), refundBankErrorText("something_else", lang), `${code} (${lang})`);
    }
    assert.match(refundBankCopy(lang).intro("12 EUR"), /ORNOVA WELLNESS DOO/);
  }
  assert.match(
    refundBankStateText({ state: "submitted", reference: null, fee: 12, currency: "EUR", expiresAt: null, ibanLast4: "8951" }, "ru"),
    /заканчивается на 8951/
  );
  assert.match(refundBankCopy("ru").safety, /никогда не спрашиваем данные карты/);
});

test("guest page and route: not indexed, no referrer, same-origin, only name and IBAN go to the CMS, nothing kept in the browser", () => {
  const page = read("app", "[lang]", "refund", "[token]", "page.tsx");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /referrer: "no-referrer"/);
  const form = read("app", "[lang]", "refund", "[token]", "RefundBankForm.tsx");
  assert.doesNotMatch(form, /localStorage|sessionStorage|console\./);
  assert.match(form, /autoComplete="off"/);
  const route = read("app", "api", "refund-bank", "[token]", "route.ts");
  assert.match(route, /sameOriginRequest\(req\)/);
  assert.match(route, /body\?\.confirm !== true/);
  assert.match(route, /JSON\.stringify\(\{ holder, iban \}\)/);
  assert.match(route, /ownerInternalHeader\(\)/);
  assert.match(route, /"Cache-Control": "no-store"/);
  assert.match(route, /ok: true, ibanLast4: String\(d\.ibanLast4/);
});

test("admin: moderation only, the IBAN shown on demand and hidden after 2 minutes, labels and errors", () => {
  const route = read("app", "api", "admin", "bookings", "[id]", "refund-bank", "route.ts");
  assert.match(route, /permissions\.includes\("moderation"\)/);
  assert.match(route, /sameOriginRequest\(req\)/);
  assert.match(route, /new Set\(\["request", "reveal", "paid"\]\)/);
  const panel = read("app", "[lang]", "admin", "AdminRefundBankPanel.tsx");
  assert.match(panel, /setTimeout\(\(\) => setShown\(null\), 120_000\)/);
  assert.doesNotMatch(panel, /localStorage|sessionStorage|console\./);
  const section = read("app", "[lang]", "admin", "AdminBookingsSection.tsx");
  assert.match(section, /<AdminRefundBankPanel lang=\{lang\} d=\{d\} canAct=\{canAct\} onChanged=\{onChanged\} \/>/);
  assert.equal(eventReasonLabel("admin_revealed_refund_bank", "ru"), "Админ открыл IBAN");
  assert.equal(messageKindLabel("guest_refund_bank_request", "ru"), "Гостю: ссылка для IBAN");
  assert.match(adminBookingErrorText("refund_bank_key_missing", "ru"), /REFUND_BANK_KEY/);
});

test("privacy policy says how the IBAN is collected, kept and erased", () => {
  const privacy = read("app", "[lang]", "privacy", "page.tsx");
  assert.match(privacy, /IBAN мы запрашиваем только через личную защищённую форму/);
  assert.match(privacy, /удаляются через 30 дней после перевода/);
  assert.match(privacy, /erased 30 days after the transfer/);
  assert.match(privacy, /brišu se 30 dana nakon uplate/);
});

test("the card says what is next on the bank refund path, and the IBAN block carries its own styles", () => {
  const section = read("app", "[lang]", "admin", "AdminBookingsSection.tsx");
  assert.match(section, /\(d\.refundBank && t\.refundHintBank\[d\.refundBank\.status\]\) \|\| t\.refundHint/);
  assert.equal((section.match(/refundHintBank: \{/g) || []).length, 3, "ru, en, me");
  assert.match(section, /Гость указал IBAN: переведите сбор из ORNOVA WELLNESS DOO/);
  const panel = read("app", "[lang]", "admin", "AdminRefundBankPanel.tsx");
  assert.match(panel, /<style jsx>/);
  assert.match(panel, /\.iban-box \{/);
  assert.match(panel, /\.action-form \{/);
});
