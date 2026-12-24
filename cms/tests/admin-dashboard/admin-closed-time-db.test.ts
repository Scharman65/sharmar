// Admin "Close time" against a real PostgreSQL (24.12.2026): the admin closes a boat for a period with a
// reason, a guest request in that time blocks it and is named, the owner cannot remove the admin's closure,
// the admin cannot remove the owner's, every closing and opening is journaled. Runs only with
// SHARMAR_PG_TEST_URL pointing to a disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  AdminClosedTimeRejection,
  adminBoatCalendar,
  adminCloseTime,
  adminOpenTime,
  logicalBoatByDocument,
} from "../../src/api/admin-dashboard/services/admin-closed-time.ts";
import { createOwnerBlackout, deleteBlackoutAs } from "../../src/api/booking/services/owner-blackouts.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

const MIGRATIONS = [
  "20260723190000-restore-booking-calendar-tables.js",
  "20260729124500-align-hold-with-logical-availability.js",
  "20261218090000-adr3-booking-lifecycle.js",
  "20261218180000-adr3-booking-calendar-window.js",
  "20261220120000-turnaround-between-trips.js",
  "20261225100000-admin-closed-time.js",
];

const DAY = 86_400_000;
const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000);
const iso = (d: Date) => d.toISOString();
const day = (n: number) => new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate()) + n * DAY);

async function setup() {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 4 } });
  await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  await knex.raw(`
    CREATE TABLE public.boats (
      id serial PRIMARY KEY, document_id varchar(255), timezone varchar(255), title varchar(255), locale varchar(255),
      owner_user_id integer, instant_booking boolean, listing_type varchar(255), published_at timestamp
    );
    CREATE TABLE public.booking_requests (
      id serial PRIMARY KEY, status varchar(255), public_token varchar(255), people_count integer,
      owner_response_due_at timestamp(6), payment_due_at timestamp(6), updated_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.experiences (id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), title varchar(255), published_at timestamp(6));
    CREATE TABLE public.booking_requests_experience_lnk (id serial PRIMARY KEY, booking_request_id integer, experience_id integer);
    CREATE TABLE public.payments (id serial PRIMARY KEY, booking_request_id integer, status text);
  `);
  for (const name of MIGRATIONS) await require(`../../database/migrations/${name}`).up(knex);
  await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex); // safe twice
  await knex.raw(`
    INSERT INTO public.boats (id, document_id, timezone, title, locale, published_at) VALUES
      (10, 'boat-A', 'Europe/Podgorica', 'Oceanis', 'en', NULL),
      (11, 'boat-A', 'Europe/Podgorica', 'Oceanis', 'en', now()),
      (12, 'boat-A', 'Europe/Podgorica', 'Океанис', 'ru', now());
    INSERT INTO public.experiences (id, document_id, locale, title, published_at) VALUES (29, 'route-p', 'ru', 'Петровац', now());
    INSERT INTO public.booking_requests (id, status, public_token, people_count) VALUES
      (5, 'pending_owner', 'a1b2c3d4-0000-4000-8000-000000000000', 2);
    INSERT INTO public.booking_requests_experience_lnk (booking_request_id, experience_id) VALUES (5, 29);
  `);
  // A guest request holds day 20, 10:00–16:00 UTC, on the English draft row.
  await knex.raw(
    `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, booking_request_id, expires_at)
     VALUES (10, ?, ?, 'hold', 0, 'EUR', 5, ?)`,
    [iso(new Date(day(20).getTime() + 10 * 3_600_000)), iso(new Date(day(20).getTime() + 16 * 3_600_000)), iso(day(3))]
  );
  return knex;
}

test("admin closes, the owner cannot open; the owner closes, the admin cannot open", { skip }, async () => {
  const knex = await setup();
  const journal: any[] = [];
  const write = async (e: any) => {
    journal.push(e);
  };
  try {
    const boat = await logicalBoatByDocument(knex, "boat-A");
    assert.deepEqual(boat, { requestedBoatId: 11, documentId: "boat-A", boatIds: [11, 12, 10] }, "published row first");
    assert.equal(await logicalBoatByDocument(knex, "boat-X"), null);
    assert.equal(await logicalBoatByDocument(knex, "bad id;"), null);

    // A reason is required.
    await assert.rejects(
      adminCloseTime(knex, { documentId: "boat-A", startUtc: iso(day(1)), endUtc: iso(day(5)), reason: " " }, write),
      (e: any) => e instanceof AdminClosedTimeRejection && e.code === "reason_required"
    );

    // Over the guest request: refused, and the request is named.
    await assert.rejects(
      adminCloseTime(knex, { documentId: "boat-A", startUtc: iso(day(15)), endUtc: iso(day(25)), reason: "Ремонт двигателя" }, write),
      (e: any) => e instanceof AdminClosedTimeRejection && e.code === "active_booking_conflict" && e.status === 409 &&
        e.conflict?.reference === "SH-A1B2C3D4"
    );

    // A guest trip that ended this morning does not block closing today.
    await knex.raw(
      `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency)
       VALUES (11, ?, ?, 'confirmed', 0, 'EUR')`,
      [iso(new Date(NOW.getTime() - 4 * 3_600_000)), iso(new Date(NOW.getTime() - 3_600_000))]
    );
    // From today 00:00 (already passed) until day 15, before the request: closed, the chosen start is kept.
    const closed = await adminCloseTime(
      knex,
      { documentId: "boat-A", startUtc: iso(day(0)), endUtc: iso(day(15)), reason: "Нет страховки", now: NOW },
      write
    );
    assert.equal(closed.closed_by, "admin");
    assert.equal(closed.boat_id, 11);
    assert.equal(closed.start_utc, day(0).toISOString().replace(".000Z", "Z"));
    assert.deepEqual(journal.map((j) => [j.action, j.comment]), [["admin_closed_time", "Нет страховки"]]);

    // The owner cannot remove it; the owner's own closure stands next to it.
    assert.deepEqual(await deleteBlackoutAs(knex, boat!, Number(closed.id), "owner"), { ok: false, code: "blackout_closed_by_admin" });
    const own = await knex.transaction((trx: any) =>
      createOwnerBlackout(trx, boat!, { start: day(30), end: day(31) }, "Чартер мимо сайта")
    );
    assert.equal(own.ok && own.blackout.closed_by, "owner");
    // Overlap with the admin's closure is refused for the owner and says who closed it.
    const overlap = await knex.transaction((trx: any) => createOwnerBlackout(trx, boat!, { start: day(2), end: day(3) }, "x"));
    assert.equal(!overlap.ok && overlap.conflict.closed_by, "admin");

    // The admin cannot remove the owner's closure.
    await assert.rejects(
      adminOpenTime(knex, { documentId: "boat-A", id: Number(own.ok && own.blackout.id) }, write),
      (e: any) => e instanceof AdminClosedTimeRejection && e.code === "blackout_closed_by_owner" && e.status === 403
    );

    // The calendar shows both closures and the guest request, without contacts.
    const cal = await adminBoatCalendar(knex, "boat-A", "ru", NOW);
    assert.deepEqual(cal!.blackouts.map((b: any) => b.closed_by), ["admin", "owner"]);
    // Today's trip that ended this morning is still shown for today; then the guest request.
    assert.deepEqual(cal!.guest_slots.map((s) => [s.kind, s.reference, s.route]), [
      ["booked", null, null],
      ["waiting_owner", "SH-A1B2C3D4", "Петровац"],
    ]);

    // The admin opens his closure; the Log says so.
    const opened = await adminOpenTime(knex, { documentId: "boat-A", id: Number(closed.id) }, write);
    assert.equal(opened.id, closed.id);
    assert.deepEqual(journal.map((j) => j.action), ["admin_closed_time", "admin_opened_time"]);
    assert.equal(journal[1].metadata.start_utc, closed.start_utc);
    const after = await adminBoatCalendar(knex, "boat-A", "ru", NOW);
    assert.deepEqual(after!.blackouts.map((b: any) => b.closed_by), ["owner"]);
  } finally {
    await knex.destroy();
  }
});
