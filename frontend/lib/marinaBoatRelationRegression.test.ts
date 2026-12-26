import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Paths below start at the repository root, whichever folder the tests are run from.
const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

function source(relativePath: string): string {
  return readFileSync(resolve(REPO_ROOT, relativePath), "utf8");
}

test("marina page filters boats through the production relation", () => {
  const page = source(
    "frontend/app/[lang]/marina/[slug]/page.tsx",
  );

  assert.match(
    page,
    /fetchBoats\(lang,\s*\{\s*homeMarinaSlug:\s*marina\.slug/,
  );

  assert.doesNotMatch(
    page,
    /fetchBoats\(lang\)\.catch/,
  );

  assert.doesNotMatch(
    page,
    /\.filter\(\(boat\) => boatMatchesMarina\(boat, marina\)\)/,
  );
});
