import assert from "node:assert/strict";
import test, { before } from "node:test";

import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// Source files use extensionless relative imports (as Strapi's TS build expects).
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

// Loaded in before(), not with top-level await, so the file runs under both `node --test` and tsx (CommonJS).
let secret: typeof import("../../src/utils/internalSecret.ts");
let ownerBoatsByUser: (typeof import("../../src/api/boat/controllers/owner-boats-by-user.ts"))["default"];
before(async () => {
  secret = await import("../../src/utils/internalSecret.ts");
  ownerBoatsByUser = (await import("../../src/api/boat/controllers/owner-boats-by-user.ts")).default;
});

function fakeCtx(headers: Record<string, string> = {}, query: Record<string, string> = {}) {
  const set: Record<string, string> = {};
  return {
    request: { headers },
    query,
    status: 0,
    body: undefined as unknown,
    set: (k: string, v: string) => {
      set[k] = v;
    },
  };
}

test("safeEqual compares secrets exactly", () => {
  assert.equal(secret.safeEqual("abc", "abc"), true);
  assert.equal(secret.safeEqual("abc", "abd"), false);
  assert.equal(secret.safeEqual("", "abc"), false);
});

test("owner token is stored only as sha256 hex", () => {
  const hash = secret.hashOwnerToken("secret-owner-token-value-123");
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, "secret-owner-token-value-123");
});

test("internal secret header is required", () => {
  process.env.SHARMAR_INTERNAL_NOTIFY_SECRET = "internal-test-secret";
  assert.equal(secret.isInternalSecretAuthorized(fakeCtx()), false);
  assert.equal(secret.isInternalSecretAuthorized(fakeCtx({ "x-sharmar-internal-secret": "wrong" })), false);
  assert.equal(secret.isInternalSecretAuthorized(fakeCtx({ "x-sharmar-internal-secret": "internal-test-secret" })), true);
});

test("owner boats-by-user rejects anonymous callers before touching the database", async () => {
  process.env.OWNER_API_TOKEN = "owner-api-test-token";
  (globalThis as any).strapi = {
    db: { connection: { raw: () => { throw new Error("database must not be queried"); } } },
    log: { error: () => {} },
  };
  const ctx = fakeCtx({}, { user_id: "1" });
  await ownerBoatsByUser.list(ctx);
  assert.equal(ctx.status, 401);
  assert.deepEqual(ctx.body, { ok: false, error: "owner_api_token_required" });
});
