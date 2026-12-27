// Deadlines that pass on their own and the owner's calendar with guest requests (24.12.2026), against a
// real PostgreSQL. Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (it drops and
// recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { deliverPendingMessages, runExpiryCycle } from "../../src/api/booking-request/services/trip-confirmation.ts";
import { guestSlotKind, listOwnerGuestSlots } from "../../src/api/booking/services/owner-blackouts.ts";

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
  "20261223100000-pre-trip-confirmation.js",
  "20261223180000-owner-not-opened-alert.js",
  "20261223200000-owner-push.js",
  "20261224090000-admin-booking-actions.js",
  "20261225110000-boat-reviews.js",
  "20261225090000-expiry-guest-notices.js",
];

const SITE = "https://preview.example.test";
const HOUR = 3_600_000;
const MIN = 60_000;
const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000);
const plus = (ms: number) => new Date(NOW.getTime() + ms);
const naive = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");

async function setup() {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 6 } });
  await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  await knex.raw(`
    CREATE TABLE public.boats (
      id serial PRIMARY KEY, document_id varchar(255), timezone varchar(255), title varchar(255),
      owner_user_id integer, instant_booking boolean, listing_type varchar(255), published_at timestamp,
      locale varchar(255)
    );
    CREATE TABLE public.booking_requests (
      id serial PRIMARY KEY, document_id varchar(255), status varchar(255), public_token varchar(255),
      start_datetime timestamp(6), end_datetime timestamp(6), booking_mode varchar(255),
      owner_response_due_at timestamp(6), payment_due_at timestamp(6), approved_at timestamp(6),
      decided_at timestamp(6), decision_note text, updated_at timestamp(6), cancellation_reason text,
      full_name varchar(255), email varchar(255), phone varchar(255), guest_locale varchar(255),
      people_count integer, owner_amount numeric, marketplace_fee_amount numeric, currency varchar(16),
      created_at timestamp(6), viewed_at timestamp(6),
      external_refund_status varchar(255) DEFAULT 'none'
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.experiences (
      id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), title varchar(255), published_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_experience_lnk (id serial PRIMARY KEY, booking_request_id integer, experience_id integer);
    CREATE TABLE public.payments (id serial PRIMARY KEY, booking_request_id integer, status text);
    CREATE TABLE public.up_users (id serial PRIMARY KEY, email varchar(255));
    CREATE TABLE public.owner_profiles (
      id serial PRIMARY KEY, first_name varchar(255), last_name varchar(255), phone varchar(255),
      whatsapp_number varchar(255), preferred_language varchar(255)
    );
    CREATE TABLE public.owner_profiles_user_lnk (id serial PRIMARY KEY, owner_profile_id integer, user_id integer);
    CREATE TABLE public.locations (id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), name varchar(255), published_at timestamp);
    CREATE TABLE public.boats_home_marina_lnk (id serial PRIMARY KEY, boat_id integer, location_id integer);
  `);
  // Before the new migration: a request that expired yesterday must never get a late e-mail.
  for (const name of MIGRATIONS.slice(0, -1)) await require(`../../database/migrations/${name}`).up(knex);
  await knex.raw(`
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test');
    INSERT INTO public.owner_profiles (id, first_name, last_name, preferred_language) VALUES (1, 'Марко', 'Петрович', 'ru');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2);
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', now()),
      (14, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', NULL),
      (20, 'boat-doc-B', 'Europe/Podgorica', 'Swift Trawler 44', 2, false, 'rent', now());
    INSERT INTO public.experiences (id, document_id, locale, title, published_at) VALUES
      (29, 'route-p', 'en', 'Petrovac', now()), (30, 'route-p', 'ru', 'Петровац', now());
  `);
  const old = await addRequest(knex, { status: "pending_owner", dueInMinutes: -24 * 60, startInHours: 100 });
  await knex.raw(`UPDATE public.booking_requests SET status = 'owner_expired' WHERE id = ?`, [old]);
  await knex.raw(
    `INSERT INTO public.booking_request_events (booking_request_id, from_status, to_status, actor, reason, created_at)
     VALUES (?, 'pending_owner', 'owner_expired', 'system', 'owner_response_deadline', now() - interval '1 day')`,
    [old]
  );
  await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex);
  // Safe to run twice: the moment from which guests are notified does not move.
  const since1 = (await knex.raw(`SELECT value FROM public.booking_lifecycle_settings WHERE key = 'guest_expiry_notices_since'`)).rows[0].value;
  await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex);
  const since2 = (await knex.raw(`SELECT value FROM public.booking_lifecycle_settings WHERE key = 'guest_expiry_notices_since'`)).rows[0].value;
  assert.equal(since1, since2);
  return { knex, old };
}

let seq = 0;
async function addRequest(
  knex: any,
  o: {
    status: string;
    startInHours: number;
    dueInMinutes?: number;
    payInMinutes?: number;
    boat?: number;
    locale?: string;
    slotStatus?: string;
    holdMinutes?: number;
  }
): Promise<number> {
  seq += 1;
  const token = `${(0xc0000000 + seq).toString(16)}-0000-4000-8000-000000000000`;
  const start = plus(o.startInHours * HOUR);
  const end = new Date(start.getTime() + 6 * HOUR);
  const res = await knex.raw(
    `INSERT INTO public.booking_requests
       (status, public_token, full_name, email, guest_locale, people_count, owner_amount, marketplace_fee_amount,
        currency, start_datetime, end_datetime, booking_mode, owner_response_due_at, payment_due_at, created_at)
     VALUES (?, ?, 'Anna Guest', ?, ?, 3, 500, 50, 'EUR', ?, ?, 'request', ?, ?, ?)
     RETURNING id`,
    [
      o.status,
      token,
      `guest${seq}@example.test`,
      o.locale ?? "en",
      naive(start),
      naive(end),
      o.dueInMinutes === undefined ? null : naive(plus(o.dueInMinutes * MIN)),
      o.payInMinutes === undefined ? null : naive(plus(o.payInMinutes * MIN)),
      naive(plus(-2 * HOUR)),
    ]
  );
  const id = Number(res.rows[0].id);
  await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, ?)`, [id, o.boat ?? 13]);
  await knex.raw(`INSERT INTO public.booking_requests_experience_lnk (booking_request_id, experience_id) VALUES (?, 29)`, [id]);
  const slotStatus = o.slotStatus ?? "hold";
  await knex.raw(
    `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, booking_request_id, expires_at)
     VALUES (?, ?, ?, ?, 0, 'EUR', ?, ?)`,
    [
      o.boat ?? 13,
      start.toISOString(),
      end.toISOString(),
      slotStatus,
      id,
      slotStatus === "hold" ? plus((o.holdMinutes ?? 24 * 60) * MIN).toISOString() : null,
    ]
  );
  return id;
}

const statusOf = async (knex: any, id: number) =>
  (await knex.raw(`SELECT status FROM public.booking_requests WHERE id = ?`, [id])).rows[0].status;
const slotOf = async (knex: any, id: number) =>
  (await knex.raw(`SELECT status FROM public.bookings WHERE booking_request_id = ?`, [id])).rows[0].status;
const kindsOf = async (knex: any) =>
  (await knex.raw(`SELECT booking_request_id AS id, kind FROM public.booking_trip_messages ORDER BY booking_request_id, kind`)).rows;

test("calendar slot kinds in the owner's words", () => {
  assert.equal(guestSlotKind("confirmed", "confirmed"), "booked");
  assert.equal(guestSlotKind("hold", "pending_owner"), "waiting_owner");
  assert.equal(guestSlotKind("hold", "approved_awaiting_payment"), "waiting_payment");
  assert.equal(guestSlotKind("hold", null), "guest_checkout");
});

test("deadlines pass every minute, the time is freed, the guest is told once", { skip }, async () => {
  const { knex, old } = await setup();
  try {
    const silent = await addRequest(knex, { status: "pending_owner", dueInMinutes: -1, startInHours: 48, locale: "ru" });
    const unpaid = await addRequest(knex, { status: "approved_awaiting_payment", payInMinutes: -1, startInHours: 50, boat: 20 });
    const waiting = await addRequest(knex, { status: "pending_owner", dueInMinutes: 120, startInHours: 60, holdMinutes: 120 });
    const booked = await addRequest(knex, { status: "confirmed", startInHours: 70, slotStatus: "confirmed" });
    const checkout = await addRequest(knex, { status: "awaiting_payment", payInMinutes: 10, startInHours: 80, holdMinutes: 10 });

    const first = await runExpiryCycle(knex, NOW);
    assert.deepEqual(first, { expired: 2, notices: 2, reviewInvites: 0 });
    assert.equal(await statusOf(knex, silent), "owner_expired");
    assert.equal(await statusOf(knex, unpaid), "payment_expired");
    assert.equal(await slotOf(knex, silent), "expired");
    assert.equal(await slotOf(knex, unpaid), "expired");
    assert.equal(await statusOf(knex, waiting), "pending_owner");
    assert.deepEqual(await kindsOf(knex), [
      { id: silent, kind: "guest_owner_expired" },
      { id: unpaid, kind: "guest_payment_expired" },
    ]);
    assert.ok(!(await kindsOf(knex)).some((m: any) => m.id === old), "a request that expired before the change gets no e-mail");

    // The next minute: nothing new, nothing twice.
    assert.deepEqual(await runExpiryCycle(knex, plus(MIN)), { expired: 0, notices: 0, reviewInvites: 0 });

    const sent: Array<{ to: string; subject: string; text: string }> = [];
    const counts = await deliverPendingMessages(knex, {
      now: NOW,
      send: async (m: any) => {
        sent.push(m);
        return "sent";
      },
      siteUrl: SITE,
      adminEmail: "admin@example.test",
      secret: "test-app-key",
      settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
    });
    assert.equal(counts.sent, 2);
    const ru = sent.find((m) => m.subject.startsWith("Владелец не ответил вовремя"))!;
    assert.match(ru.subject, /Oceanis 46, SH-/);
    assert.match(ru.text, /не ответил на вашу заявку вовремя/);
    assert.match(ru.text, /Вы ничего не оплачивали\./);
    assert.match(ru.text, /Выбрать другую дату или лодку: https:\/\/preview\.example\.test\/ru\/boats/);
    const en = sent.find((m) => m.subject.startsWith("Payment time expired"))!;
    assert.match(en.text, /the time is free again\. Nothing was charged\./);
    assert.match(en.text, /\/en\/boats/);

    // The owner's calendar: live requests and bookings of all rows of the boat, no expired ones, no contacts.
    const slots = await listOwnerGuestSlots(knex, { requestedBoatId: 13, documentId: "boat-doc-A", boatIds: [13, 14] }, "ru", NOW);
    assert.deepEqual(
      slots.map((s) => [s.kind, s.route, s.guests]),
      [
        ["waiting_owner", "Петровац", 3],
        ["booked", "Петровац", 3],
        ["waiting_payment", "Петровац", 3],
      ]
    );
    assert.match(String(slots[0].reference), /^SH-[0-9A-F]{8}$/);
    assert.ok(slots[0].owner_response_due_utc);
    assert.ok(!JSON.stringify(slots).includes("example.test"), "no guest e-mail in the owner's calendar");
    assert.ok(!JSON.stringify(slots).includes("Anna"), "no guest name in the owner's calendar");
    // The checkout hold ends after 10 minutes: then the time is free and leaves the owner's calendar.
    const later = await listOwnerGuestSlots(knex, { requestedBoatId: 13, documentId: "boat-doc-A", boatIds: [13, 14] }, "en", plus(11 * MIN));
    assert.deepEqual(later.map((s) => [s.kind, s.route]), [["waiting_owner", "Petrovac"], ["booked", "Petrovac"]]);
    void booked;
    void checkout;
  } finally {
    await knex.destroy();
  }
});
