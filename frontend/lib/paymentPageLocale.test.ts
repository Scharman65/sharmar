import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 26.12.2026: the payment page named the boat and the route from the booked (English) row. The page now sends its
// language with the payment request, and the proxy passes only a known language on to the CMS.
const page = readFileSync(new URL("../app/[lang]/payments/[public_token]/page.tsx", import.meta.url), "utf8");
const proxy = readFileSync(new URL("../app/api/payments/intent/route.ts", import.meta.url), "utf8");

test("the payment page asks for names in its language", () => {
  assert.match(page, /body: JSON\.stringify\(\{ public_token: publicToken, locale: lang \}\)/);
  assert.match(page, /\/api\/booking-status\/\$\{encodeURIComponent\(publicToken\)\}\?locale=\$\{lang\}/);
});

test("the payment proxy passes on only en, ru or me", () => {
  assert.match(proxy, /rawLocale === "en" \|\| rawLocale === "ru" \|\| rawLocale === "me" \? rawLocale : null/);
  assert.match(proxy, /\.\.\.\(locale \? \{ locale \} : \{\}\)/);
});
