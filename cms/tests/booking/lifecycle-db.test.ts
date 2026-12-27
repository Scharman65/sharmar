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
  loadGuestPendingLimit,
  lockGuestAndCountPendingOverlaps,
  LifecycleConfigError,
} from "../../src/api/booking-request/services/lifecycle-db.ts";
import { guestIdentityKeys } from "../../src/api/booking-request/services/lifecycle.ts";
import {
  createOwnerBlackout,
  deleteOwnerBlackout,
  listOwnerBlackouts,
} from "../../src/api/booking/services/owner-blackouts.ts";
import { addDaysIso, loadCalendarWindow, todayInTimeZone } from "../../src/api/booking/services/calendar-window.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

const MIGRATIONS = [
  "20260723190000-restore-booking-calendar-tables.js",
  "20260729124500-align-hold-with-logical-availability.js",
  "20261218090000-adr3-booking-lifecycle.js",
  "20261218180000-adr3-booking-calendar-window.js",
  "20261220120000-turnaround-between-trips.js",
  "20261220150000-guest-pending-request-limit.js",
  "20261225100000-admin-closed-time.js",
  "20261227120000-calendar-busy-turnaround.js",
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
      owner_user_id integer, instant_booking boolean, listing_type varchar(255), published_at timestamp,
      locale varchar(255)
    );
    CREATE TABLE public.booking_requests (
      id serial PRIMARY KEY, document_id varchar(255), status varchar(255), public_token varchar(255),
      start_datetime timestamp(6), end_datetime timestamp(6), booking_mode varchar(255),
      owner_response_due_at timestamp(6), payment_due_at timestamp(6), approved_at timestamp(6),
      decided_at timestamp(6), decision_note text, updated_at timestamp(6),
      email varchar(255), phone varchar(255)
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.payments (id serial PRIMARY KEY, booking_request_id integer, status text);
  `);
  const TURNAROUND = MIGRATIONS.indexOf("20261220120000-turnaround-between-trips.js");
  for (const name of MIGRATIONS.slice(0, TURNAROUND)) {
    await require(`../../database/migrations/${name}`).up(knex);
  }
  // One boat, two locale rows of the same document (as Strapi stores i18n).
  await knex.raw(`
    INSERT INTO public.boats (id, document_id, timezone, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 2, true, 'rent', now()),
      (14, 'boat-doc-A', 'Europe/Podgorica', 2, true, 'rent', now()),
      (20, 'boat-doc-B', 'Europe/Podgorica', 3, true, 'rent', now());
  `);
  // Trips booked before the turnaround existed may sit back to back; the turnaround migration must not fail on them.
  await knex.raw(`
    INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency) VALUES
      (20, ?::timestamptz, ?::timestamptz, 'confirmed', 0.1, 'EUR'),
      (20, ?::timestamptz, ?::timestamptz, 'confirmed', 0.1, 'EUR');
  `, [at(200, "08:00"), at(200, "10:00"), at(200, "10:00"), at(200, "12:00")]);
  for (const name of MIGRATIONS.slice(TURNAROUND)) {
    await require(`../../database/migrations/${name}`).up(knex);
  }
  // Running the ADR-0003 migrations again, in order, must be harmless (idempotent).
  // (Re-running only an older one would put back its older function bodies.)
  for (const name of MIGRATIONS.slice(2)) {
    await require(`../../database/migrations/${name}`).up(knex);
  }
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
      for (const name of MIGRATIONS.slice(3)) await require(`../../database/migrations/${name}`).up(knex);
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
      // The trip itself plus one hour of turnaround on each side.
      assert.equal(live.length, 8);
      assert.ok(!live.includes(`${day} 10:00-11:00`) && !live.includes(`${day} 11:00-12:00`));
      assert.ok(!live.includes(`${day} 09:00-10:00`) && !live.includes(`${day} 12:00-13:00`));
      assert.ok(live.includes(`${day} 08:00-09:00`) && live.includes(`${day} 13:00-14:00`));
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

    await t.test("turnaround setting: default 60 minutes, invalid values fall back", async () => {
      const turn = async () => rows(await knex.raw(`SELECT public.booking_turnaround_minutes() AS m`))[0].m;
      assert.equal(await turn(), 60);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '500'::jsonb WHERE key = 'turnaround_minutes'`);
      assert.equal(await turn(), 60);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"abc"'::jsonb WHERE key = 'turnaround_minutes'`);
      assert.equal(await turn(), 60);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '30'::jsonb WHERE key = 'turnaround_minutes'`);
      assert.equal(await turn(), 30);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '60'::jsonb WHERE key = 'turnaround_minutes'`);
    });

    await t.test("trips booked before the turnaround keep turnaround 0 and stay valid", async () => {
      const legacy = rows(await knex.raw(
        `SELECT turnaround_minutes AS t, occupied_until_utc = slot_end_utc AS same FROM public.bookings
         WHERE boat_id = 20 AND slot_start_utc >= ?::date AND slot_start_utc < ?::date ORDER BY slot_start_utc`,
        [dayIso(200), dayIso(201)]
      ));
      assert.deepEqual(legacy, [{ t: 0, same: true }, { t: 0, same: true }]);
      // New trips still keep the current turnaround away from them.
      assert.equal((await hold(knex, 20, at(200, "12:00"), at(200, "13:00"))).code, "OCCUPIED");
      assert.equal((await hold(knex, 20, at(200, "13:00"), at(200, "14:00"))).code, "CREATED");
    });

    await t.test("hold_booking keeps the turnaround on both sides of a trip", async () => {
      const day = await localDay(14);
      const h = async (from: string, to: string) => (await hold(knex, 20, await localToUtc(day, from), await localToUtc(day, to))).code;
      assert.equal(await h("10:00", "12:00"), "CREATED");
      assert.equal(await h("12:00", "14:00"), "OCCUPIED"); // starts right after: no time to prepare
      assert.equal(await h("12:30", "14:00"), "OCCUPIED");
      assert.equal(await h("08:00", "09:30"), "OCCUPIED"); // ends 30 minutes before the next trip
      assert.equal(await h("13:00", "15:00"), "CREATED"); // exactly one hour after
      assert.equal(await h("08:00", "09:00"), "CREATED"); // exactly one hour before
      const created = rows(await knex.raw(
        `SELECT turnaround_minutes AS t, occupied_until_utc - slot_end_utc = interval '60 minutes' AS ok FROM public.bookings
         WHERE boat_id = 20 AND status = 'hold' AND slot_start_utc = ?::timestamptz`,
        [await localToUtc(day, "10:00")]
      ))[0];
      assert.deepEqual(created, { t: 60, ok: true });
      // The calendar offers only what hold_booking accepts: 16:00-20:00 is left.
      assert.deepEqual(await availability(20, day, day), [
        `${day} 16:00-17:00`, `${day} 17:00-18:00`, `${day} 18:00-19:00`, `${day} 19:00-20:00`,
      ]);
      // Another boat is not affected.
      assert.equal((await availability(13, day, day)).length, 16);
    });

    await t.test("the database itself refuses a trip inside another trip's turnaround", async () => {
      const day = await localDay(14);
      await assert.rejects(
        knex.raw(
          `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency)
           VALUES (20, ?::timestamptz, ?::timestamptz, 'confirmed', 0.1, 'EUR')`,
          [await localToUtc(day, "15:00"), await localToUtc(day, "15:30")]
        ),
        /bookings_no_overlap_turnaround_v1/
      );
      // Inactive rows (expired, cancelled) never block.
      await knex.raw(
        `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency)
         VALUES (20, ?::timestamptz, ?::timestamptz, 'expired', 0.1, 'EUR')`,
        [await localToUtc(day, "15:00"), await localToUtc(day, "15:30")]
      );
      await assert.rejects(
        knex.raw(`UPDATE public.bookings SET turnaround_minutes = 500 WHERE boat_id = 20 AND status = 'expired'`),
        /bookings_turnaround_minutes_range_v1/
      );
    });

    await t.test("a stored turnaround still protects after the setting is lowered", async () => {
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '0'::jsonb WHERE key = 'turnaround_minutes'`);
      try {
        const day = await localDay(14);
        // 13:00-15:00 was booked with 60 minutes; with the setting at 0 the function allows 15:00, the database does not.
        assert.equal((await hold(knex, 20, await localToUtc(day, "15:00"), await localToUtc(day, "16:00"))).code, "OCCUPIED");
        assert.equal((await hold(knex, 20, await localToUtc(day, "16:00"), await localToUtc(day, "17:00"))).code, "CREATED");
        // With 0 minutes, trips booked now may sit back to back.
        assert.equal((await hold(knex, 20, await localToUtc(day, "17:00"), await localToUtc(day, "18:00"))).code, "CREATED");
      } finally {
        await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '60'::jsonb WHERE key = 'turnaround_minutes'`);
      }
    });

    await t.test("busy time from another calendar gets the turnaround; time closed by the owner does not", async () => {
      // closed_by = 'calendar' is allowed once calendar feeds exist (20261226130000); mirror that here.
      await knex.raw(`ALTER TABLE public.boat_blackouts DROP CONSTRAINT IF EXISTS boat_blackouts_closed_by_check`);
      await knex.raw(`ALTER TABLE public.boat_blackouts ADD CONSTRAINT boat_blackouts_closed_by_check CHECK (closed_by IN ('owner', 'admin', 'calendar'))`);
      const close = async (day: string, from: string, to: string, by: string) =>
        knex.raw(
          `INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason, closed_by)
           VALUES (20, (?::timestamptz AT TIME ZONE 'UTC'), (?::timestamptz AT TIME ZONE 'UTC'), 'test', ?)`,
          [await localToUtc(day, from), await localToUtc(day, to), by]
        );
      const h = async (day: string, from: string, to: string) => (await hold(knex, 20, await localToUtc(day, from), await localToUtc(day, to))).code;

      // A trip elsewhere 12:00-14:00: one hour before and after is kept free.
      const busyDay = await localDay(16);
      await close(busyDay, "12:00", "14:00", "calendar");
      const offered = await availability(20, busyDay, busyDay);
      assert.equal(offered.length, 8);
      for (const gone of ["11:00-12:00", "12:00-13:00", "13:00-14:00", "14:00-15:00"]) assert.ok(!offered.includes(`${busyDay} ${gone}`), gone);
      assert.ok(offered.includes(`${busyDay} 10:00-11:00`) && offered.includes(`${busyDay} 15:00-16:00`));
      assert.equal(await h(busyDay, "14:00", "15:00"), "INVALID_SLOT"); // starts right after the external trip
      assert.equal(await h(busyDay, "10:00", "11:30"), "INVALID_SLOT"); // ends 30 minutes before it
      assert.equal(await h(busyDay, "15:00", "16:00"), "CREATED");
      assert.equal(await h(busyDay, "10:00", "11:00"), "CREATED");

      // The owner closed 12:00-14:00 himself: exactly that is blocked.
      const ownerDay = await localDay(17);
      await close(ownerDay, "12:00", "14:00", "owner");
      const ownerOffered = await availability(20, ownerDay, ownerDay);
      assert.equal(ownerOffered.length, 10);
      assert.ok(ownerOffered.includes(`${ownerDay} 11:00-12:00`) && ownerOffered.includes(`${ownerDay} 14:00-15:00`));
      assert.equal(await h(ownerDay, "14:00", "15:00"), "CREATED");
    });

    // Live unpaid request of a guest, linked to a held slot like requestCreate does.
    let tokenSeq = 0;
    const guestRequest = async (o: { boat: number; day: number; from: string; to: string; status?: string; email?: string | null; phone?: string | null; expired?: boolean }) => {
      const h = await hold(knex, o.boat, at(o.day, o.from), at(o.day, o.to));
      assert.equal(h.code, "CREATED");
      const br = rows(await knex.raw(
        `INSERT INTO public.booking_requests (status, public_token, email, phone) VALUES (?, ?, ?, ?) RETURNING id`,
        [o.status ?? "pending_owner", `guest-${++tokenSeq}`, o.email ?? null, o.phone ?? null]
      ))[0];
      await knex.raw(
        `UPDATE public.bookings SET booking_request_id = ?, expires_at = now() + ?::interval WHERE id = ?`,
        [br.id, o.expired ? "-1 minute" : "2 days", h.out_booking_id]
      );
      return { br: br.id, slot: h.out_booking_id };
    };
    const count = (keys: ReturnType<typeof guestIdentityKeys>, day: number, from: string, to: string) =>
      knex.transaction((trx: any) => lockGuestAndCountPendingOverlaps(trx, keys, new Date(at(day, from)), new Date(at(day, to))));

    await t.test("guest request limit: seeded 2, invalid value is a configuration error", async () => {
      assert.equal(await loadGuestPendingLimit(knex), 2);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '0'::jsonb WHERE key = 'max_pending_requests_per_guest_same_time'`);
      await assert.rejects(loadGuestPendingLimit(knex), LifecycleConfigError);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '"two"'::jsonb WHERE key = 'max_pending_requests_per_guest_same_time'`);
      await assert.rejects(loadGuestPendingLimit(knex), LifecycleConfigError);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '2'::jsonb WHERE key = 'max_pending_requests_per_guest_same_time'`);
      // Re-running the migration keeps an admin-edited value.
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '3'::jsonb WHERE key = 'max_pending_requests_per_guest_same_time'`);
      await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex);
      assert.equal(await loadGuestPendingLimit(knex), 3);
      await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = '2'::jsonb WHERE key = 'max_pending_requests_per_guest_same_time'`);
    });

    await t.test("guest requests for overlapping time are counted across boats, by e-mail or phone", async () => {
      const guest = guestIdentityKeys({ email: "Guest@Mail.com", phone: "+382 67 111 222" });
      await guestRequest({ boat: 20, day: 80, from: "10:00", to: "12:00", email: "guest@mail.com", phone: "067 999 000" });
      await guestRequest({ boat: 13, day: 80, from: "11:00", to: "13:00", status: "approved_awaiting_payment", email: "other@mail.com", phone: "+38267111222" });
      assert.equal(await count(guest, 80, "11:30", "12:30"), 2); // overlaps both
      assert.equal(await count(guest, 80, "08:00", "10:30"), 1); // overlaps the first only
      assert.equal(await count(guest, 80, "13:00", "15:00"), 0); // starts when the second ends
      assert.equal(await count(guestIdentityKeys({ email: "GUEST@mail.com" }), 80, "10:00", "13:00"), 1);
      assert.equal(await count(guestIdentityKeys({ phone: "38267111222" }), 80, "10:00", "13:00"), 1);
      assert.equal(await count(guestIdentityKeys({ email: "someone@else.com", phone: "+382 69 000 000" }), 80, "10:00", "13:00"), 0);
      assert.equal(await count(guestIdentityKeys({}), 80, "10:00", "13:00"), 0);
    });

    await t.test("paid, declined and lapsed requests do not count", async () => {
      const keys = guestIdentityKeys({ email: "quiet@mail.com" });
      await guestRequest({ boat: 20, day: 81, from: "08:00", to: "10:00", status: "confirmed", email: "quiet@mail.com" });
      await guestRequest({ boat: 20, day: 81, from: "11:00", to: "13:00", status: "declined", email: "quiet@mail.com" });
      await guestRequest({ boat: 20, day: 81, from: "14:00", to: "16:00", email: "quiet@mail.com", expired: true });
      assert.equal(await count(keys, 81, "08:00", "20:00"), 0);
      await guestRequest({ boat: 13, day: 81, from: "08:00", to: "10:00", status: "awaiting_payment", email: "quiet@mail.com" });
      assert.equal(await count(keys, 81, "08:00", "20:00"), 1);
    });

    await t.test("two requests of one guest at the same moment are counted one after the other", async () => {
      const keys = guestIdentityKeys({ email: "race@mail.com" });
      await guestRequest({ boat: 20, day: 82, from: "10:00", to: "12:00", email: "race@mail.com" });
      const t1 = await knex.transaction();
      const t2 = await knex.transaction();
      try {
        assert.equal(await lockGuestAndCountPendingOverlaps(t1, keys, new Date(at(82, "10:00")), new Date(at(82, "12:00"))), 1);
        // t1 creates its request while still holding the guest lock.
        const h = rows(await t1.raw(`SELECT * FROM public.hold_booking(13, ?::timestamptz, ?::timestamptz, 0.1, 15)`, [at(82, "10:00"), at(82, "12:00")]))[0];
        const br = rows(await t1.raw(`INSERT INTO public.booking_requests (status, public_token, email) VALUES ('pending_owner', 'race-2', 'race@mail.com') RETURNING id`))[0];
        await t1.raw(`UPDATE public.bookings SET booking_request_id = ?, expires_at = now() + interval '2 days' WHERE id = ?`, [br.id, h.out_booking_id]);
        // t2 waits on the guest lock instead of counting the old state.
        const p2 = lockGuestAndCountPendingOverlaps(t2, keys, new Date(at(82, "10:00")), new Date(at(82, "12:00")));
        await new Promise((r) => setTimeout(r, 300));
        await t1.commit();
        assert.equal(await p2, 2);
        await t2.commit();
      } finally {
        if (!t1.isCompleted()) await t1.rollback();
        if (!t2.isCompleted()) await t2.rollback();
      }
    });

    // Owner-closed time ("Закрыть время").
    const boatA = { requestedBoatId: 13, documentId: "boat-doc-A", boatIds: [13, 14] };
    const boatB = { requestedBoatId: 20, documentId: "boat-doc-B", boatIds: [20] };
    const close = (boat: typeof boatA, start: string, end: string, reason = "rented by phone") =>
      knex.transaction((trx: any) => createOwnerBlackout(trx, boat, { start: new Date(start), end: new Date(end) }, reason));

    await t.test("owner closes time: stored in UTC, blocks holds and the calendar of every locale row", async () => {
      // 11:00 at UTC+1 is 10:00 UTC.
      const r = await close(boatA, `${dayIso(90)}T11:00:00+01:00`, `${dayIso(90)}T14:00:00Z`);
      assert.ok(r.ok);
      if (r.ok) {
        assert.equal(r.blackout.start_utc, `${dayIso(90)}T10:00:00Z`);
        assert.equal(r.blackout.end_utc, `${dayIso(90)}T14:00:00Z`);
        assert.equal(r.blackout.boat_id, 13);
      }
      assert.equal((await hold(knex, 14, at(90, "12:00"), at(90, "13:00"))).code, "INVALID_SLOT");
      assert.equal((await hold(knex, 14, at(90, "15:00"), at(90, "16:00"))).code, "CREATED");
      const listed = await listOwnerBlackouts(knex, boatA);
      assert.ok(listed.some((b: any) => b.start_utc === `${dayIso(90)}T10:00:00Z`));
    });

    await t.test("closed time cannot overlap other closed time or a live guest hold; a lapsed hold does not block", async () => {
      const overlap = await close(boatA, at(90, "13:00"), at(90, "14:30"));
      assert.deepEqual(overlap.ok ? null : overlap.code, "blackout_overlap");
      // 15:00-16:00 on boat 14 is a live hold from the previous test.
      const busy = await close(boatA, at(90, "15:30"), at(90, "17:00"));
      assert.deepEqual(busy.ok ? null : busy.code, "active_booking_conflict");
      await knex.raw(
        `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, expires_at)
         VALUES (20, ?::timestamptz, ?::timestamptz, 'hold', 0.1, 'EUR', now() - interval '1 minute')`,
        [at(93, "10:00"), at(93, "12:00")]
      );
      assert.ok((await close(boatB, at(93, "09:00"), at(93, "13:00"))).ok);
      // Touching ends are fine: 14:00 is where the first closure ends.
      assert.ok((await close(boatA, at(90, "14:00"), at(90, "15:00"))).ok);
    });

    await t.test("closed time is removed only through its own boat", async () => {
      const r = await close(boatB, at(94, "08:00"), at(94, "10:00"));
      assert.ok(r.ok);
      const id = r.ok ? Number(r.blackout.id) : 0;
      assert.equal(await deleteOwnerBlackout(knex, boatA, id), null);
      const deleted = await deleteOwnerBlackout(knex, boatB, id);
      assert.equal(deleted?.start_utc, `${dayIso(94)}T08:00:00Z`);
      assert.equal((await hold(knex, 20, at(94, "08:00"), at(94, "10:00"))).code, "CREATED");
    });

    await t.test("an owner closing time and a guest holding it at the same moment: exactly one wins", async () => {
      const t1 = await knex.transaction();
      const t2 = await knex.transaction();
      try {
        const r1 = await createOwnerBlackout(t1, boatB, { start: new Date(at(95, "10:00")), end: new Date(at(95, "12:00")) }, "phone");
        assert.ok(r1.ok);
        // The guest's hold waits on the same per-boat lock, then sees the closure.
        const p2 = t2.raw(`SELECT * FROM public.hold_booking(20, ?::timestamptz, ?::timestamptz, 0.1, 15)`, [at(95, "11:00"), at(95, "12:00")]);
        await new Promise((r) => setTimeout(r, 300));
        await t1.commit();
        assert.equal(rows(await p2)[0].code, "INVALID_SLOT");
        await t2.commit();
      } finally {
        if (!t1.isCompleted()) await t1.rollback();
        if (!t2.isCompleted()) await t2.rollback();
      }
    });
  } finally {
    await knex.destroy();
  }
});
