// Integration test for the ADR-0003 lifecycle migration and DB helpers against a real PostgreSQL.
// Runs only when SHARMAR_PG_TEST_URL points to a disposable, empty database
// (e.g. postgres://postgres@localhost:55432/lifecycle_test). It creates and drops its own schema objects.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  attachHoldToRequest,
  expireLifecycle,
  loadLifecycleSettings,
  loadTimingRules,
  lockHoldByPublicId,
  lockRequestByPublicToken,
  ownerHasCompletedRental,
  applyEffectiveInstantBooking,
} from "../../src/api/booking-request/services/lifecycle-db.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

const MIGRATIONS = [
  "20260723190000-restore-booking-calendar-tables.js",
  "20260729124500-align-hold-with-logical-availability.js",
  "20261218090000-adr3-booking-lifecycle.js",
];

async function setup() {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 6 } });
  await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  // Minimal stand-ins for the Strapi-managed tables the lifecycle touches.
  await knex.raw(`
    CREATE TABLE public.boats (
      id serial PRIMARY KEY, document_id varchar(255), timezone varchar(255),
      owner_user_id integer, instant_booking boolean, listing_type varchar(255), published_at timestamp
    );
    CREATE TABLE public.booking_requests (
      id serial PRIMARY KEY, document_id varchar(255), status varchar(255), public_token varchar(255),
      start_datetime timestamp(6), end_datetime timestamp(6), booking_mode varchar(255),
      owner_response_due_at timestamp(6), payment_due_at timestamp(6), approved_at timestamp(6),
      decided_at timestamp(6), decision_note text, updated_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.payments (id serial PRIMARY KEY, booking_request_id integer, status text);
  `);
  for (const name of MIGRATIONS) {
    await require(`../../database/migrations/${name}`).up(knex);
  }
  // Running the lifecycle migration twice must be harmless (idempotent).
  await require(`../../database/migrations/${MIGRATIONS[2]}`).up(knex);
  // One boat, two locale rows of the same document (as Strapi stores i18n).
  await knex.raw(`
    INSERT INTO public.boats (id, document_id, timezone, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 2, true, 'rent', now()),
      (14, 'boat-doc-A', 'Europe/Podgorica', 2, true, 'rent', now()),
      (20, 'boat-doc-B', 'Europe/Podgorica', 3, true, 'rent', now());
  `);
  return knex;
}

const rows = (r: any) => r.rows as any[];
const hold = async (knex: any, boatId: number, start: string, end: string) =>
  rows(await knex.raw(`SELECT * FROM public.hold_booking(?::int, ?::timestamptz, ?::timestamptz, 0.1, 15)`, [boatId, start, end]))[0];

test("lifecycle migration + DB helpers", { skip }, async (t) => {
  const knex = await setup();
  try {
    await t.test("seeded timing rules and settings load", async () => {
      const rules = await loadTimingRules(knex);
      assert.equal(rules.length, 6);
      assert.deepEqual(rules[0], { minHours: 168, maxHours: null, ownerResponseHours: 48, paymentWindowHours: 12 });
      const settings = await loadLifecycleSettings(knex);
      assert.deepEqual(settings, {
        instantHoldMinutes: 15,
        checkoutHoldMinutes: 30,
        paymentCutoffHoursBeforeStart: 2,
        requestModeMinHoursBeforeStart: 6,
        cancellationPolicyVersion: "B-2026-12-17",
      });
    });

    await t.test("a slot held on one locale row is occupied for the other locale row", async () => {
      const a = await hold(knex, 13, "2027-01-10T08:00:00Z", "2027-01-10T16:00:00Z");
      assert.equal(a.code, "CREATED");
      const b = await hold(knex, 14, "2027-01-10T10:00:00Z", "2027-01-10T12:00:00Z");
      assert.equal(b.code, "OCCUPIED");
    });

    await t.test("concurrent holds on two locale rows of one boat: exactly one wins", async () => {
      const t1 = await knex.transaction();
      const t2 = await knex.transaction();
      try {
        const r1 = rows(await t1.raw(`SELECT * FROM public.hold_booking(13, '2027-02-01T08:00:00'::timestamp, '2027-02-01T16:00:00'::timestamp, 0.1, 15)`))[0];
        assert.equal(r1.code, "CREATED");
        // t2 blocks on the per-boat advisory lock until t1 commits, then sees t1's hold.
        const p2 = t2.raw(`SELECT * FROM public.hold_booking(14, '2027-02-01T09:00:00'::timestamp, '2027-02-01T11:00:00'::timestamp, 0.1, 15)`);
        await new Promise((r) => setTimeout(r, 300));
        await t1.commit();
        const r2 = rows(await p2)[0];
        assert.equal(r2.code, "OCCUPIED");
        await t2.commit();
      } finally {
        if (!t1.isCompleted()) await t1.rollback();
        if (!t2.isCompleted()) await t2.rollback();
      }
      const n = rows(await knex.raw(`SELECT count(*)::int AS n FROM public.bookings WHERE status='hold' AND slot_start_utc >= '2027-02-01' AND slot_start_utc < '2027-02-02'`))[0].n;
      assert.equal(n, 1);
    });

    await t.test("hold is locked, matched and attached to exactly one request", async () => {
      const h = await hold(knex, 20, "2027-03-05T08:00:00Z", "2027-03-05T14:00:00Z");
      const br = rows(await knex.raw(`INSERT INTO public.booking_requests (status, public_token, start_datetime, end_datetime) VALUES ('pending_owner','tok-1','2027-03-05 08:00:00','2027-03-05 14:00:00') RETURNING id`))[0];
      await knex.transaction(async (trx: any) => {
        const locked = await lockHoldByPublicId(trx, h.out_public_id);
        assert.ok(locked);
        assert.equal(locked!.boatDocumentId, "boat-doc-B");
        assert.equal(locked!.slotStartUtc.toISOString(), "2027-03-05T08:00:00.000Z");
        assert.equal(locked!.bookingRequestId, null);
        await attachHoldToRequest(trx, locked!.id, br.id, new Date("2027-03-01T12:00:00Z"));
      });
      // The same hold cannot be attached again.
      await assert.rejects(
        knex.transaction((trx: any) => attachHoldToRequest(trx, h.out_booking_id, br.id, new Date())),
        /hold_attach_failed/
      );
      const locked = await knex.transaction((trx: any) => lockRequestByPublicToken(trx, "tok-1"));
      assert.equal(locked?.start?.toISOString(), "2027-03-05T08:00:00.000Z");
      assert.equal(locked?.status, "pending_owner");
    });

    await t.test("a request cannot own two live slots", async () => {
      const br = rows(await knex.raw(`SELECT id FROM public.booking_requests WHERE public_token='tok-1'`))[0];
      const h2 = await hold(knex, 20, "2027-03-06T08:00:00Z", "2027-03-06T14:00:00Z");
      await assert.rejects(
        knex.raw(`UPDATE public.bookings SET booking_request_id = ? WHERE id = ?`, [br.id, h2.out_booking_id]),
        /bookings_one_active_slot_per_request_v1/
      );
    });

    await t.test("expiry: owner deadline, payment deadline, paid requests untouched, slots released", async () => {
      const mk = async (status: string, token: string, ownerDue: string | null, payDue: string | null, slotStart: string) => {
        const h = await hold(knex, 20, slotStart, new Date(new Date(slotStart).getTime() + 2 * 3600_000).toISOString());
        const br = rows(await knex.raw(
          `INSERT INTO public.booking_requests (status, public_token, owner_response_due_at, payment_due_at) VALUES (?,?,?,?) RETURNING id`,
          [status, token, ownerDue, payDue]
        ))[0];
        await knex.raw(`UPDATE public.bookings SET booking_request_id=?, expires_at = now() + interval '1 day' WHERE id=?`, [br.id, h.out_booking_id]);
        return { br: br.id, slot: h.out_booking_id };
      };
      const past = "2020-01-01 00:00:00";
      const future = "2099-01-01 00:00:00";
      const ownerLate = await mk("pending_owner", "x-owner-late", past, null, "2027-04-01T08:00:00Z");
      const ownerOk = await mk("pending_owner", "x-owner-ok", future, null, "2027-04-02T08:00:00Z");
      const payLate = await mk("approved_awaiting_payment", "x-pay-late", null, past, "2027-04-03T08:00:00Z");
      const instantLate = await mk("awaiting_payment", "x-instant-late", null, past, "2027-04-04T08:00:00Z");
      const paidLate = await mk("awaiting_payment", "x-paid-late", null, past, "2027-04-05T08:00:00Z");
      await knex.raw(`INSERT INTO public.payments (booking_request_id, status) VALUES (?, 'succeeded')`, [paidLate.br]);

      await expireLifecycle(knex);
      const st = async (id: number) => rows(await knex.raw(`SELECT status FROM public.booking_requests WHERE id=?`, [id]))[0].status;
      const slot = async (id: number) => rows(await knex.raw(`SELECT status FROM public.bookings WHERE id=?`, [id]))[0].status;
      assert.equal(await st(ownerLate.br), "owner_expired");
      assert.equal(await slot(ownerLate.slot), "expired");
      assert.equal(await st(ownerOk.br), "pending_owner");
      assert.equal(await slot(ownerOk.slot), "hold");
      assert.equal(await st(payLate.br), "payment_expired");
      assert.equal(await slot(payLate.slot), "expired");
      assert.equal(await st(instantLate.br), "payment_expired");
      assert.equal(await st(paidLate.br), "awaiting_payment");
      assert.equal(await slot(paidLate.slot), "hold");

      const ev = rows(await knex.raw(
        `SELECT booking_request_id, from_status, to_status, actor, reason FROM public.booking_request_events ORDER BY id`
      ));
      assert.deepEqual(
        ev.map((e) => [e.booking_request_id, e.from_status, e.to_status, e.actor, e.reason]),
        [
          [ownerLate.br, "pending_owner", "owner_expired", "system", "owner_response_deadline"],
          [payLate.br, "approved_awaiting_payment", "payment_expired", "system", "payment_deadline"],
          [instantLate.br, "awaiting_payment", "payment_expired", "system", "payment_deadline"],
        ]
      );
      // Second run changes nothing.
      await expireLifecycle(knex);
      assert.equal(rows(await knex.raw(`SELECT count(*)::int AS n FROM public.booking_request_events`))[0].n, 3);
    });

    await t.test("owner has a completed rental only after a confirmed trip has ended", async () => {
      assert.equal(await ownerHasCompletedRental(knex, 13), false);
      const future = rows(await knex.raw(`INSERT INTO public.booking_requests (status, end_datetime) VALUES ('confirmed', '2099-01-01 10:00:00') RETURNING id`))[0];
      await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, 14)`, [future.id]);
      assert.equal(await ownerHasCompletedRental(knex, 13), false);
      const pending = rows(await knex.raw(`INSERT INTO public.booking_requests (status, end_datetime) VALUES ('pending_owner', '2020-01-01 10:00:00') RETURNING id`))[0];
      await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, 14)`, [pending.id]);
      assert.equal(await ownerHasCompletedRental(knex, 13), false);
      const done = rows(await knex.raw(`INSERT INTO public.booking_requests (status, end_datetime) VALUES ('confirmed', '2020-01-01 10:00:00') RETURNING id`))[0];
      await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, 14)`, [done.id]);
      // Any boat of the same owner counts (locale row 14 -> owner 2 -> boat 13).
      assert.equal(await ownerHasCompletedRental(knex, 13), true);
      assert.equal(await ownerHasCompletedRental(knex, 20), false);
    });

    await t.test("public instant_booking shows only when it is actually available", async () => {
      const items = [
        { id: 13, instant_booking: true },
        { id: 20, instant_booking: true },
        { id: 14, instant_booking: false },
        { id: 999, instant_booking: true },
        { title: "no id", instant_booking: true },
      ];
      await applyEffectiveInstantBooking(knex, items);
      assert.deepEqual(items.map((i) => i.instant_booking), [true, false, false, false, false]);
    });
  } finally {
    await knex.destroy();
  }
});
