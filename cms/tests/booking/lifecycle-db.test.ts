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
import { addDaysIso, loadCalendarWindow, todayInTimeZone } from "../../src/api/booking/services/calendar-window.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

const MIGRATIONS = [
  "20260723190000-restore-booking-calendar-tables.js",
  "20260729124500-align-hold-with-logical-availability.js",
  "20261218090000-adr3-booking-lifecycle.js",
  "20261218180000-adr3-booking-calendar-window.js",
];

// Slots are placed relative to today: hold_booking() rejects past starts and starts beyond the horizon.
const DAY_MS = 86_400_000;
const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").getTime();
const dayIso = (offsetDays: number) => new Date(todayUtc + offsetDays * DAY_MS).toISOString().slice(0, 10);
const at = (offsetDays: number, hhmm: string) => `${dayIso(offsetDays)}T${hhmm}:00Z`;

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
      const a = await hold(knex, 13, at(30, "08:00"), at(30, "16:00"));
      assert.equal(a.code, "CREATED");
      const b = await hold(knex, 14, at(30, "10:00"), at(30, "12:00"));
      assert.equal(b.code, "OCCUPIED");
    });

    await t.test("concurrent holds on two locale rows of one boat: exactly one wins", async () => {
      const t1 = await knex.transaction();
      const t2 = await knex.transaction();
      try {
        const r1 = rows(await t1.raw(`SELECT * FROM public.hold_booking(13, ?::timestamp, ?::timestamp, 0.1, 15)`, [`${dayIso(40)} 08:00:00`, `${dayIso(40)} 16:00:00`]))[0];
        assert.equal(r1.code, "CREATED");
        // t2 blocks on the per-boat advisory lock until t1 commits, then sees t1's hold.
        const p2 = t2.raw(`SELECT * FROM public.hold_booking(14, ?::timestamp, ?::timestamp, 0.1, 15)`, [`${dayIso(40)} 09:00:00`, `${dayIso(40)} 11:00:00`]);
        await new Promise((r) => setTimeout(r, 300));
        await t1.commit();
        const r2 = rows(await p2)[0];
        assert.equal(r2.code, "OCCUPIED");
        await t2.commit();
      } finally {
        if (!t1.isCompleted()) await t1.rollback();
        if (!t2.isCompleted()) await t2.rollback();
      }
      const n = rows(await knex.raw(`SELECT count(*)::int AS n FROM public.bookings WHERE status='hold' AND slot_start_utc >= ?::date AND slot_start_utc < ?::date`, [dayIso(40), dayIso(41)]))[0].n;
      assert.equal(n, 1);
    });

    await t.test("hold is locked, matched and attached to exactly one request", async () => {
      const h = await hold(knex, 20, at(50, "08:00"), at(50, "14:00"));
      const br = rows(await knex.raw(`INSERT INTO public.booking_requests (status, public_token, start_datetime, end_datetime) VALUES ('pending_owner','tok-1',?,?) RETURNING id`, [`${dayIso(50)} 08:00:00`, `${dayIso(50)} 14:00:00`]))[0];
      await knex.transaction(async (trx: any) => {
        const locked = await lockHoldByPublicId(trx, h.out_public_id);
        assert.ok(locked);
        assert.equal(locked!.boatDocumentId, "boat-doc-B");
        assert.equal(locked!.slotStartUtc.toISOString(), `${dayIso(50)}T08:00:00.000Z`);
        assert.equal(locked!.bookingRequestId, null);
        await attachHoldToRequest(trx, locked!.id, br.id, new Date(at(46, "12:00")));
      });
      // The same hold cannot be attached again.
      await assert.rejects(
        knex.transaction((trx: any) => attachHoldToRequest(trx, h.out_booking_id, br.id, new Date())),
        /hold_attach_failed/
      );
      const locked = await knex.transaction((trx: any) => lockRequestByPublicToken(trx, "tok-1"));
      assert.equal(locked?.start?.toISOString(), `${dayIso(50)}T08:00:00.000Z`);
      assert.equal(locked?.status, "pending_owner");
    });

    await t.test("a request cannot own two live slots", async () => {
      const br = rows(await knex.raw(`SELECT id FROM public.booking_requests WHERE public_token='tok-1'`))[0];
      const h2 = await hold(knex, 20, at(51, "08:00"), at(51, "14:00"));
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
      const ownerLate = await mk("pending_owner", "x-owner-late", past, null, at(60, "08:00"));
      const ownerOk = await mk("pending_owner", "x-owner-ok", future, null, at(61, "08:00"));
      const payLate = await mk("approved_awaiting_payment", "x-pay-late", null, past, at(62, "08:00"));
      const instantLate = await mk("awaiting_payment", "x-instant-late", null, past, at(63, "08:00"));
      const paidLate = await mk("awaiting_payment", "x-paid-late", null, past, at(64, "08:00"));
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

    const TZ = "Europe/Podgorica";
    const localDay = async (offset: number) => addDaysIso(await todayInTimeZone(knex, TZ), offset);
    const localToUtc = async (day: string, hhmm: string) =>
      rows(await knex.raw(
        `SELECT to_char((?::timestamp AT TIME ZONE ?) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS v`,
        [`${day} ${hhmm}:00`, TZ]
      ))[0].v as string;
    const availability = async (boatId: number, from: string, to: string) =>
      rows(await knex.raw(
        `SELECT to_char(slot_start_utc AT TIME ZONE 'UTC' AT TIME ZONE ?, 'YYYY-MM-DD HH24:MI') AS s,
                to_char(slot_end_utc AT TIME ZONE 'UTC' AT TIME ZONE ?, 'YYYY-MM-DD HH24:MI') AS e
         FROM public.get_boat_availability(?, ?::date, ?::date, 60) ORDER BY 1`,
        [TZ, TZ, boatId, from, to]
      )).map((r) => `${r.s}-${r.e.slice(11)}`);

    await t.test("calendar window settings: seeded defaults, invalid values fall back", async () => {
      assert.deepEqual(await loadCalendarWindow(knex), { horizonDays: 365, dayStartLocal: "08:00", dayEndLocal: "20:00" });
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"25:00"'::jsonb WHERE key = 'default_day_start_local'`);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '0'::jsonb WHERE key = 'booking_horizon_days'`);
      assert.deepEqual(await loadCalendarWindow(knex), { horizonDays: 365, dayStartLocal: "08:00", dayEndLocal: "20:00" });
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"21:00"'::jsonb WHERE key = 'default_day_start_local'`);
      assert.deepEqual(await loadCalendarWindow(knex), { horizonDays: 365, dayStartLocal: "08:00", dayEndLocal: "20:00" });
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"08:00"'::jsonb WHERE key = 'default_day_start_local'`);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '365'::jsonb WHERE key = 'booking_horizon_days'`);
      // Re-running the migration keeps admin-edited values.
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"09:00"'::jsonb WHERE key = 'default_day_start_local'`);
      await require(`../../database/migrations/${MIGRATIONS[3]}`).up(knex);
      assert.equal((await loadCalendarWindow(knex)).dayStartLocal, "09:00");
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"08:00"'::jsonb WHERE key = 'default_day_start_local'`);
    });

    await t.test("availability without own rules: 08:00-20:00 local, one-hour slots", async () => {
      const day = await localDay(10);
      const slots = await availability(20, day, day);
      assert.equal(slots.length, 12);
      assert.equal(slots[0], `${day} 08:00-09:00`);
      assert.equal(slots[11], `${day} 19:00-20:00`);
    });

    await t.test("availability window: no past days, nothing beyond the horizon", async () => {
      assert.deepEqual(await availability(20, await localDay(-5), await localDay(-1)), []);
      assert.equal((await availability(20, await localDay(365), await localDay(365))).length, 12);
      assert.deepEqual(await availability(20, await localDay(366), await localDay(370)), []);
      // Today never offers a start that has already begun.
      const nowUtc = Date.now();
      const today = await localDay(0);
      const todays = rows(await knex.raw(
        `SELECT to_char(slot_start_utc, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS s FROM public.get_boat_availability(20, ?::date, ?::date, 60)`,
        [today, today]
      ));
      assert.ok(todays.every((r) => Date.parse(r.s) > nowUtc));
    });

    await t.test("availability: a lapsed hold frees its slot, a live hold blocks it (any session time zone)", async () => {
      const day = await localDay(11);
      const start = await localToUtc(day, "10:00");
      const end = await localToUtc(day, "12:00");
      const ins = rows(await knex.raw(
        `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, expires_at)
         VALUES (20, ?::timestamptz, ?::timestamptz, 'hold', 0.1, 'EUR', now() - interval '1 minute') RETURNING id`,
        [start, end]
      ))[0];
      assert.equal((await availability(20, day, day)).length, 12);
      await knex.raw(`UPDATE public.bookings SET expires_at = now() + interval '10 minutes' WHERE id = ?`, [ins.id]);
      const live = await availability(20, day, day);
      assert.equal(live.length, 10);
      assert.ok(!live.includes(`${day} 10:00-11:00`) && !live.includes(`${day} 11:00-12:00`));
      assert.ok(live.includes(`${day} 09:00-10:00`) && live.includes(`${day} 12:00-13:00`));
    });

    await t.test("hold_booking enforces the same window", async () => {
      const yesterday = await localDay(-1);
      assert.equal((await hold(knex, 20, await localToUtc(yesterday, "10:00"), await localToUtc(yesterday, "12:00"))).code, "SLOT_IN_PAST");
      const far = await localDay(366);
      assert.equal((await hold(knex, 20, await localToUtc(far, "10:00"), await localToUtc(far, "12:00"))).code, "OUT_OF_HORIZON");
      const day = await localDay(12);
      assert.equal((await hold(knex, 20, await localToUtc(day, "06:00"), await localToUtc(day, "09:00"))).code, "INVALID_SLOT");
      assert.equal((await hold(knex, 20, await localToUtc(day, "18:00"), await localToUtc(day, "21:00"))).code, "INVALID_SLOT");
      assert.equal((await hold(knex, 20, await localToUtc(day, "14:00"), await localToUtc(day, "20:00"))).code, "CREATED");
      const last = await localDay(365);
      assert.equal((await hold(knex, 20, await localToUtc(last, "08:00"), await localToUtc(last, "10:00"))).code, "CREATED");
    });

    await t.test("own availability rules still win over the default day", async () => {
      await knex.raw(`INSERT INTO public.boat_availability_rules (boat_id, weekday, start_time_local, end_time_local, active)
                      SELECT 13, w, time '06:00', time '22:00', true FROM generate_series(0, 6) AS w`);
      const day = await localDay(13);
      const slots = await availability(13, day, day);
      assert.equal(slots.length, 16);
      assert.equal(slots[0], `${day} 06:00-07:00`);
      assert.equal((await hold(knex, 14, await localToUtc(day, "06:00"), await localToUtc(day, "08:00"))).code, "CREATED");
    });
  } finally {
    await knex.destroy();
  }
});
