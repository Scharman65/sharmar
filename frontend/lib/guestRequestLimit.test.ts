import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Calendar protection (C2, 20.12.2026): the CMS refuses a new request when the same guest already has
// the allowed number of unpaid requests for overlapping time. The site must pass the code through and
// explain it in the guest's language instead of showing the raw code.
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

test("the request API passes too_many_pending_requests to the page as a lifecycle conflict", () => {
  const route = read("app", "api", "request", "route.ts");
  const codes = route.slice(route.indexOf("const LIFECYCLE_CONFLICT_CODES"), route.indexOf("]);", route.indexOf("const LIFECYCLE_CONFLICT_CODES")));
  assert.match(codes, /"too_many_pending_requests"/);
});

test("the request page explains the limit in every language", () => {
  const page = read("app", "[lang]", "request", "page.tsx");
  assert.match(page, /too_many_pending_requests: copy\.tooManyPendingRequests/);
  const texts = [...page.matchAll(/tooManyPendingRequests: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(texts.length, 3);
  assert.ok(texts.some((t) => t.startsWith("У вас уже есть заявки на это время")));
  assert.ok(texts.some((t) => t.startsWith("Već imate zahtjeve")));
  assert.ok(texts.some((t) => t.startsWith("You already have requests")));
});

test("a booking-rule refusal is not shown as a failure with an e-mail fallback", () => {
  const page = read("app", "[lang]", "request", "page.tsx");
  const titles = [...page.matchAll(/refusedTitle: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(titles.sort(), ["This request cannot be sent", "Zahtjev nije moguće poslati", "Заявку нельзя отправить"].sort());
  // Every lifecycle refusal code is mapped to guest text and marks the message as a refusal.
  for (const code of ["hold_required", "hold_expired", "request_mode_unavailable", "too_close_to_start", "too_many_pending_requests"]) {
    assert.match(page, new RegExp(`${code}: copy\\.`));
  }
  assert.match(page, /if \(refusal\) \{\s*setErrorRefused\(true\);\s*setError\(refusal\);\s*setFallbackMailto\(null\);/);
  // The "error, send by e-mail" wording appears only for real failures that offer an e-mail fallback.
  assert.match(page, /\{!errorRefused && fallbackMailto \? \(\s*<div className="kicker" style=\{\{ marginTop: 6 \}\}>\s*\{tr\.booking\.errorText\}/);
});
