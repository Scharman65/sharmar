import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Audit 23.12.2026: the owner's boat list hid titles containing "test"/"draft" (e.g. "Contest 42CS")
// and drafts untouched for 30 days, so the owner lost access to their own boat.
const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const sql = readFileSync(join(root, "src", "api", "boat", "controllers", "owner-boats-by-user.ts"), "utf8");

test("owner boats are not filtered by title words or by age", () => {
  assert.doesNotMatch(sql, /not like '%test%'/);
  assert.doesNotMatch(sql, /not like '%draft%'/);
  assert.doesNotMatch(sql, /interval '30 days'/);
  assert.match(sql, /b\.archived_at is null/);
});
