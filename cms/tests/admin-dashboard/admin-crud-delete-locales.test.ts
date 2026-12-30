// Admin "delete" for boats and routes must remove every language version (bug found 28.12.2026: Strapi 5 deletes
// only the default locale when no locale is given, leaving the other versions half-deleted).
import assert from "node:assert/strict";
import test from "node:test";

import { deleteAllLocales } from "../../dist/src/api/admin-crud/services/admin-crud.js";

type Call = { name: string; payload: unknown };

function fakeStrapi(rowsLeftAfterDelete: number) {
  const calls: Call[] = [];
  let rolledBack = false;
  (globalThis as { strapi?: unknown }).strapi = {
    db: {
      async transaction(callback: () => Promise<unknown>) {
        try {
          return await callback();
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      },
      query(uid: string) {
        return {
          async count(payload: unknown) {
            calls.push({ name: `${uid}.count`, payload });
            return rowsLeftAfterDelete;
          },
        };
      },
    },
    documents(uid: string) {
      return {
        async delete(payload: unknown) {
          calls.push({ name: `${uid}.delete`, payload });
          return {};
        },
      };
    },
  };
  return { calls, rolledBack: () => rolledBack };
}

test("deletes every locale of a route and confirms no row of the document is left", async () => {
  const fake = fakeStrapi(0);
  const remaining = await deleteAllLocales("api::experience.experience", "route-doc");
  assert.equal(remaining, 0);
  assert.deepEqual(fake.calls[0], {
    name: "api::experience.experience.delete",
    payload: { documentId: "route-doc", locale: "*" },
  });
  assert.deepEqual(fake.calls[1], {
    name: "api::experience.experience.count",
    payload: { where: { documentId: "route-doc" } },
  });
  assert.equal(fake.rolledBack(), false);
});

test("if any language version survives, the delete is rolled back and reported", async () => {
  const fake = fakeStrapi(2);
  const remaining = await deleteAllLocales("api::boat.boat", "boat-doc");
  assert.equal(remaining, 2);
  assert.equal(fake.rolledBack(), true);
});
