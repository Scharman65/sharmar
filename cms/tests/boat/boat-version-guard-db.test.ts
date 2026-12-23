// Re-publishing a boat must not delete its slots, closed time or request links (incident 24.12.2026).
// Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (drops and recreates the public schema).
// The fake Strapi actions below copy what Strapi 5 does: publish deletes the published row and creates a new one
// from the draft, copying the draft's request links; discardDraft recreates drafts from the published rows.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { BoatVersionGuardError, guardLocales, registerBoatVersionGuard } from "../../src/api/boat/services/boat-version-guard";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

test("guardLocales", () => {
  assert.deepEqual(guardLocales("ru"), ["ru"]);
  assert.equal(guardLocales("*"), null);
  assert.equal(guardLocales(undefined), null);
  assert.deepEqual(guardLocales(["en", "ru"]), ["en", "ru"]);
  assert.equal(guardLocales(["en", "*"]), null);
});

test("publish, unpublish and discard keep slots, closed time and request links; deleting a boat with them is refused", { skip }, async () => {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 2 } });
  try {
    await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await knex.raw(`
      CREATE TABLE boats (id serial PRIMARY KEY, document_id text, locale text, published_at timestamptz, title text);
      CREATE TABLE bookings (id serial PRIMARY KEY, boat_id int REFERENCES boats(id) ON DELETE CASCADE, status text);
      CREATE TABLE boat_blackouts (id serial PRIMARY KEY, boat_id int REFERENCES boats(id) ON DELETE CASCADE);
      CREATE TABLE booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id int, boat_id int REFERENCES boats(id) ON DELETE CASCADE,
        UNIQUE (booking_request_id, boat_id));
    `);
    const now = new Date();
    // Oceanis-like boat: drafts 1-3, published 4-6; another boat 7.
    await knex("boats").insert([
      { id: 1, document_id: "oc", locale: "en", published_at: null },
      { id: 2, document_id: "oc", locale: "ru", published_at: null },
      { id: 3, document_id: "oc", locale: "sr-Latn-ME", published_at: null },
      { id: 4, document_id: "oc", locale: "en", published_at: now },
      { id: 5, document_id: "oc", locale: "ru", published_at: now },
      { id: 6, document_id: "oc", locale: "sr-Latn-ME", published_at: now },
      { id: 7, document_id: "other", locale: "en", published_at: now },
    ]);
    await knex.raw("select setval('boats_id_seq', 100)");
    await knex("bookings").insert([{ boat_id: 4, status: "hold" }, { boat_id: 5, status: "confirmed" }, { boat_id: 7, status: "hold" }]);
    await knex("boat_blackouts").insert([{ boat_id: 6 }]);
    await knex("booking_requests_boat_lnk").insert([
      { booking_request_id: 10, boat_id: 4 },
      { booking_request_id: 11, boat_id: 5 },
      { booking_request_id: 12, boat_id: 7 },
    ]);

    // Strapi's db.transaction: joins the current transaction (AsyncLocalStorage in Strapi), else opens one.
    let current: any = null;
    const q = () => current ?? knex;
    const transaction = async (cb: (p: { trx: any }) => Promise<unknown>) => {
      if (current) return cb({ trx: current });
      return knex.transaction(async (trx: any) => {
        current = trx;
        try {
          return await cb({ trx });
        } finally {
          current = null;
        }
      });
    };
    let middleware: ((ctx: any, next: () => Promise<unknown>) => Promise<unknown>) | null = null;
    registerBoatVersionGuard({
      documents: { use: (fn: any) => (middleware = fn) },
      db: { transaction },
      log: { info() {}, warn() {} },
    } as never);
    assert.ok(middleware);

    const copyLinks = async (fromId: number, toId: number) => {
      const links = await q()("booking_requests_boat_lnk").where({ boat_id: fromId });
      for (const link of links) {
        await q()("booking_requests_boat_lnk").insert({ booking_request_id: link.booking_request_id, boat_id: toId }).onConflict().ignore();
      }
    };
    const publish = (locale: string) =>
      middleware!({ uid: "api::boat.boat", action: "publish", params: { documentId: "oc", locale } }, async () => {
        await q()("boats").where({ document_id: "oc", locale }).whereNotNull("published_at").delete();
        const draft = await q()("boats").where({ document_id: "oc", locale }).whereNull("published_at").first();
        const [created] = await q()("boats").insert({ document_id: "oc", locale, published_at: q().fn.now() }).returning("id");
        await copyLinks(draft.id, created.id ?? created);
      });
    const discard = () =>
      middleware!({ uid: "api::boat.boat", action: "discardDraft", params: { documentId: "oc" } }, async () => {
        await q()("boats").where({ document_id: "oc" }).whereNull("published_at").delete();
        for (const published of await q()("boats").where({ document_id: "oc" }).whereNotNull("published_at")) {
          const [created] = await q()("boats").insert({ document_id: "oc", locale: published.locale, published_at: null }).returning("id");
          await copyLinks(published.id, created.id ?? created);
        }
      });

    const published = async (locale: string) =>
      (await knex("boats").where({ document_id: "oc", locale }).whereNotNull("published_at").first()).id;
    const expectSettled = async (label: string) => {
      const refs = await knex("bookings").join("boats", "boats.id", "bookings.boat_id").where("boats.document_id", "oc").select("bookings.status", "boats.locale", "boats.published_at");
      assert.equal(refs.length, 2, `${label}: slots kept`);
      assert.ok(refs.every((row: any) => row.published_at), `${label}: slots on published rows`);
      assert.equal((await knex("bookings").where({ status: "confirmed" }).first()).boat_id, await published("ru"), `${label}: same language`);
      const blackouts = await knex("boat_blackouts").join("boats", "boats.id", "boat_blackouts.boat_id").where("boats.document_id", "oc");
      assert.equal(blackouts.length, 1, `${label}: closed time kept`);
      for (const request of [10, 11]) {
        const links = await knex("booking_requests_boat_lnk").where({ booking_request_id: request });
        assert.equal(links.length, 1, `${label}: request ${request} has one link`);
        const boat = await knex("boats").where({ id: links[0].boat_id }).first();
        assert.equal(boat.document_id, "oc");
        assert.ok(boat.published_at, `${label}: request ${request} on published row`);
      }
      assert.equal((await knex("bookings").where({ boat_id: 7 }).count("* as n"))[0].n, "1", `${label}: other boat untouched`);
      assert.equal((await knex("booking_requests_boat_lnk").where({ boat_id: 7 }).count("* as n"))[0].n, "1");
    };

    for (const locale of ["en", "ru", "sr-Latn-ME"]) await publish(locale);
    await expectSettled("publish each language");
    await publish("ru");
    await publish("ru");
    await expectSettled("publish twice");
    await discard();
    await expectSettled("discard draft");

    // Admin publish runs inside its own transaction that has already updated the boat rows (staging deadlock case).
    await knex.raw("set statement_timeout = 5000");
    await transaction(async ({ trx }) => {
      await trx("boats").where({ document_id: "oc" }).update({ title: "moderated" });
      await publish("ru");
      await publish("en");
    });
    await expectSettled("publish inside the admin transaction");

    // A publish that fails rolls back the moves too: nothing is left on drafts.
    await assert.rejects(
      transaction(async () => {
        await middleware!({ uid: "api::boat.boat", action: "publish", params: { documentId: "oc", locale: "ru" } }, async () => {
          await q()("boats").where({ document_id: "oc", locale: "ru" }).whereNotNull("published_at").delete();
          throw new Error("publish failed");
        });
      }),
      /publish failed/
    );
    await expectSettled("failed publish");

    // Unpublish: references move to the drafts and stay there.
    await middleware!({ uid: "api::boat.boat", action: "unpublish", params: { documentId: "oc" } }, async () => {
      await q()("boats").where({ document_id: "oc" }).whereNotNull("published_at").delete();
    });
    const onDrafts = await knex("bookings").join("boats", "boats.id", "bookings.boat_id").where("boats.document_id", "oc");
    assert.equal(onDrafts.length, 2, "unpublish keeps slots");
    assert.equal((await knex("booking_requests_boat_lnk").whereIn("booking_request_id", [10, 11]).count("* as n"))[0].n, "2");
    for (const locale of ["en", "ru", "sr-Latn-ME"]) await publish(locale);
    await expectSettled("publish after unpublish");

    // Deleting one language moves its references to another language of the same boat.
    await middleware!({ uid: "api::boat.boat", action: "delete", params: { documentId: "oc", locale: "sr-Latn-ME" } }, async () => {
      await q()("boats").where({ document_id: "oc", locale: "sr-Latn-ME" }).delete();
    });
    assert.equal((await knex("boat_blackouts").count("* as n"))[0].n, "1", "closed time kept after deleting a language");

    // Deleting the whole boat with slots is refused and nothing is deleted.
    let deleted = false;
    await assert.rejects(
      middleware!({ uid: "api::boat.boat", action: "delete", params: { documentId: "oc" } }, async () => {
        deleted = true;
      }),
      (error: unknown) => error instanceof BoatVersionGuardError && error.code === "boat_has_linked_records"
    );
    assert.equal(deleted, false);

    // Other content types and actions pass straight through.
    let called = 0;
    await middleware!({ uid: "api::experience.experience", action: "publish", params: { documentId: "x" } }, async () => {
      called += 1;
    });
    await middleware!({ uid: "api::boat.boat", action: "update", params: { documentId: "oc" } }, async () => {
      called += 1;
    });
    assert.equal(called, 2);
  } finally {
    await knex.destroy();
  }
});
