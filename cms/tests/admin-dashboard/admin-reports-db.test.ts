// Admin "Reports" against a real PostgreSQL: money by the day it moved, requests by the day they were sent,
// boats and owners, localized names, duplicate payment records counted once. Runs only with
// SHARMAR_PG_TEST_URL pointing to a disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  buildAdminReport,
  outcomeOf,
  parseReportLang,
  parseReportRange,
  summarizeReport,
  type ReportRow,
} from "../../src/api/admin-dashboard/services/admin-reports.ts";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;

// December 2026 in Montenegro (UTC+1): 1 Dec 00:00 local .. 1 Jan 00:00 local.
const DEC = { from: new Date("2026-11-30T23:00:00Z"), to: new Date("2026-12-31T23:00:00Z") };

async function setup() {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 4 } });
  await knex.raw(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  await knex.raw(`
    CREATE TABLE public.boats (
      id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), title varchar(255),
      owner_user_id integer, published_at timestamp(6)
    );
    CREATE TABLE public.locations (
      id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), name varchar(255), published_at timestamp(6)
    );
    CREATE TABLE public.boats_home_marina_lnk (id serial PRIMARY KEY, boat_id integer, location_id integer);
    CREATE TABLE public.experiences (
      id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), title varchar(255), published_at timestamp(6)
    );
    CREATE TABLE public.booking_requests (
      id serial PRIMARY KEY, status varchar(255), public_token varchar(255), booking_mode varchar(255),
      people_count integer, cancellation_reason varchar(255),
      start_datetime timestamp(6), end_datetime timestamp(6), created_at timestamp(6),
      owner_amount numeric, marketplace_fee_amount numeric, customer_total_amount numeric, currency varchar(16),
      external_refund_status varchar(255) DEFAULT 'none', external_refund_completed_at timestamptz
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.booking_requests_experience_lnk (id serial PRIMARY KEY, booking_request_id integer, experience_id integer);
    CREATE TABLE public.bookings (
      id serial PRIMARY KEY, booking_request_id integer, boat_id integer, slot_start_utc timestamptz, slot_end_utc timestamptz
    );
    CREATE TABLE public.payments (
      id serial PRIMARY KEY, booking_request_id integer, status varchar(255), amount_cents integer, currency varchar(16),
      provider varchar(255), provider_intent_id varchar(255), created_at timestamp(6), updated_at timestamp(6)
    );
    CREATE TABLE public.booking_request_events (
      id bigserial PRIMARY KEY, booking_request_id integer, from_status text, to_status text, actor text, reason text,
      details jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now()
    );
    CREATE TABLE public.owner_profiles (
      id serial PRIMARY KEY, first_name varchar(255), last_name varchar(255), company_name varchar(255)
    );
    CREATE TABLE public.owner_profiles_user_lnk (id serial PRIMARY KEY, owner_profile_id integer, user_id integer);
  `);
  await knex.raw(`
    INSERT INTO public.owner_profiles (id, first_name, last_name, company_name) VALUES
      (1, 'Марко', 'Петрович', NULL), (2, NULL, NULL, 'Adriatic DOO');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2), (2, 3);
    -- Boat A: draft and published rows in two languages; requests link to the English draft row.
    INSERT INTO public.boats (id, document_id, locale, title, owner_user_id, published_at) VALUES
      (10, 'boat-A', 'en', 'Oceanis 46.', 2, NULL),
      (11, 'boat-A', 'en', 'Oceanis 46.', 2, now()),
      (12, 'boat-A', 'ru', 'Океанис 46', 2, now()),
      (20, 'boat-B', 'en', 'Swift Trawler 44', 3, now());
    INSERT INTO public.locations (id, document_id, locale, name, published_at) VALUES
      (1, 'marina-bar', 'en', 'Bar', now()), (2, 'marina-bar', 'ru', 'Бар', now());
    INSERT INTO public.boats_home_marina_lnk (boat_id, location_id) VALUES (10, 1), (11, 1), (12, 2), (20, 1);
    INSERT INTO public.experiences (id, document_id, locale, title, published_at) VALUES
      (29, 'route-p', 'en', 'Petrovac', now()), (30, 'route-p', 'ru', 'Петровац', now());
  `);
  return knex;
}

let seq = 0;
async function request(
  knex: any,
  o: {
    boat: number;
    status: string;
    created: string;
    mode?: string;
    reason?: string | null;
    refund?: { status: string; at?: string };
  }
): Promise<number> {
  seq += 1;
  const token = `${(0xb0000000 + seq).toString(16)}-0000-4000-8000-000000000000`;
  const res = await knex.raw(
    `INSERT INTO public.booking_requests
       (status, public_token, booking_mode, people_count, cancellation_reason, start_datetime, end_datetime, created_at,
        owner_amount, marketplace_fee_amount, customer_total_amount, currency, external_refund_status, external_refund_completed_at)
     VALUES (?, ?, ?, 4, ?, '2027-06-01 08:00', '2027-06-01 14:00', ?, 500, 50, 550, 'EUR', ?, ?)
     RETURNING id`,
    [
      o.status,
      token,
      o.mode ?? "request",
      o.reason ?? null,
      o.created,
      o.refund?.status ?? "none",
      o.refund?.at ?? null,
    ]
  );
  const id = Number(res.rows[0].id);
  await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, ?)`, [id, o.boat]);
  await knex.raw(`INSERT INTO public.booking_requests_experience_lnk (booking_request_id, experience_id) VALUES (?, 29)`, [id]);
  return id;
}

async function pay(knex: any, id: number, at: string, intent: string, status = "succeeded") {
  await knex.raw(
    `INSERT INTO public.payments (booking_request_id, status, amount_cents, currency, provider, provider_intent_id, created_at, updated_at)
     VALUES (?, ?, 5000, 'EUR', 'dodo', ?, ?, ?)`,
    [id, status, intent, at, at]
  );
}

async function ownerEvent(knex: any, id: number, reason: "owner_approved" | "owner_declined", at: string) {
  await knex.raw(
    `INSERT INTO public.booking_request_events (booking_request_id, to_status, actor, reason, created_at) VALUES (?, 'x', 'owner', ?, ?)`,
    [id, reason, at]
  );
}

test("report periods and language are validated", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  assert.deepEqual(parseReportRange("2026-11-30T23:00:00Z", "2026-12-31T23:00:00Z", now), DEC);
  assert.deepEqual(parseReportRange("", "", now), { from: null, to: now });
  assert.equal(parseReportRange("2026-12-31T23:00:00Z", "2026-11-30T23:00:00Z", now), null, "from after to");
  assert.equal(parseReportRange("not a date", "", now), null);
  assert.equal(parseReportRange("2000-01-01T00:00:00Z", "2026-12-01T00:00:00Z", now), null, "longer than 11 years");
  assert.equal(parseReportLang("me"), "me");
  assert.equal(parseReportLang("de"), "ru");
});

test("what happened to a request, in words the admin uses", () => {
  assert.equal(outcomeOf({ status: "pending_owner", cancellationReason: null }), "waiting_owner");
  assert.equal(outcomeOf({ status: "approved_awaiting_payment", cancellationReason: null }), "waiting_payment");
  assert.equal(outcomeOf({ status: "owner_expired", cancellationReason: null }), "owner_no_answer");
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: "owner_no_show" }), "cancelled_owner");
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: "weather" }), "cancelled_weather");
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: null }), "cancelled_other");
  // Codes written by the site itself (seen on staging 24.12.2026).
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: "guest_cancelled_pre_trip" }), "cancelled_guest");
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: "admin_cancelled" }), "cancelled_admin");
  assert.equal(outcomeOf({ status: "cancelled", cancellationReason: "admin_cancelled_after_payment" }), "cancelled_admin");
});

test("a payment in another currency is never added to euros", () => {
  const row = (over: Partial<ReportRow>): ReportRow => ({
    id: 1, reference: "SH-1", status: "confirmed", bookingMode: "instant", createdAt: "2026-12-02T10:00:00.000Z",
    tripStart: null, tripEnd: null, guests: 2, boatDocumentId: "b", boatTitle: "B", marina: null, route: null,
    ownerKey: "1", ownerName: "O", totalCents: 55000, feeCents: 5000, ownerCashCents: 50000, currency: "EUR",
    feePaidCents: 5000, feePaidAt: "2026-12-02T11:00:00.000Z", paymentNeedsReview: false, refundStatus: "none",
    refundCompletedAt: null, cancellationReason: null, ownerDecision: null, ownerDecidedAt: null,
    createdInPeriod: true, paidInPeriod: true, refundedInPeriod: false, ...over,
  });
  const report = summarizeReport([row({}), row({ id: 2, currency: "USD" })], DEC, { refundsWaiting: 0, truncated: false });
  assert.equal(report.money.feesPaid.cents, 5000);
  assert.deepEqual(report.otherCurrencies, ["USD"]);
});

test("December report on PostgreSQL", { skip }, async () => {
  const knex = await setup();
  try {
    // 1. Boat A, owner approved after 2 hours, fee paid; the payment webhook was stored twice.
    const r1 = await request(knex, { boat: 10, status: "confirmed", created: "2026-12-03 10:00" });
    await ownerEvent(knex, r1, "owner_approved", "2026-12-03T12:00:00Z");
    await pay(knex, r1, "2026-12-03 13:00", "pay_1");
    await pay(knex, r1, "2026-12-03 13:05", "pay_1");
    // 2. Boat A, declined after 30 minutes.
    const r2 = await request(knex, { boat: 11, status: "declined", created: "2026-12-05 10:00" });
    await ownerEvent(knex, r2, "owner_declined", "2026-12-05T10:30:00Z");
    // 3. Boat A, the owner did not answer.
    await request(knex, { boat: 12, status: "owner_expired", created: "2026-12-06 10:00" });
    // 4. Boat B, instant, paid, then cancelled by the owner; refund completed on 10 Dec.
    const r4 = await request(knex, {
      boat: 20, status: "cancelled", created: "2026-12-07 09:00", mode: "instant", reason: "owner",
      refund: { status: "completed", at: "2026-12-10T09:00:00Z" },
    });
    await pay(knex, r4, "2026-12-07 09:10", "pay_4");
    // 5. Boat B, sent on 30 Nov 22:00 Montenegro time (before December), paid on 1 Dec.
    const r5 = await request(knex, { boat: 20, status: "confirmed", created: "2026-11-30 21:00", mode: "instant" });
    await pay(knex, r5, "2026-12-01 08:00", "pay_5");
    // 6. November, never paid: not in the December report.
    await request(knex, { boat: 10, status: "payment_expired", created: "2026-11-10 10:00" });
    // 7. Boat A, guest did not pay; a payment record waits for a check.
    const r7 = await request(knex, { boat: 10, status: "payment_expired", created: "2026-12-08 10:00" });
    await pay(knex, r7, "2026-12-08 11:00", "pay_7", "succeeded_needs_review");
    // 8. January, a refund still to be made: counted in "refunds waiting", not in December.
    await request(knex, { boat: 20, status: "cancelled", created: "2027-01-05 10:00", refund: { status: "required" } });

    const report = await buildAdminReport(knex, DEC, "ru");

    assert.deepEqual(report.money, {
      feesPaid: { count: 3, cents: 15000 },
      refunded: { count: 1, cents: 5000 },
      incomeCents: 10000,
      tripsValueCents: 110000,
      ownersCashCents: 100000,
    });
    assert.equal(report.requests.total, 5);
    assert.equal(report.requests.bookings, 2);
    assert.deepEqual(report.requests.outcomes, {
      confirmed: 1,
      declined: 1,
      owner_no_answer: 1,
      cancelled_owner: 1,
      guest_no_payment: 1,
    });
    assert.equal(report.refundsWaiting, 1);
    assert.equal(report.paymentsNeedingReview, 1);
    assert.equal(report.truncated, false);
    assert.equal(report.rows.length, 6, "five sent in December plus one paid in December");

    const first = report.rows.find((r) => r.id === r1)!;
    assert.equal(first.boatTitle, "Океанис 46");
    assert.equal(first.marina, "Бар");
    assert.equal(first.route, "Петровац");
    assert.equal(first.ownerName, "Марко Петрович");
    assert.equal(first.feePaidCents, 5000, "the same payment stored twice counts once");
    assert.equal(first.feePaidAt, "2026-12-03T13:00:00.000Z");
    const late = report.rows.find((r) => r.id === r5)!;
    assert.equal(late.createdInPeriod, false);
    assert.equal(late.paidInPeriod, true);
    const refunded = report.rows.find((r) => r.id === r4)!;
    assert.equal(refunded.refundCompletedAt, "2026-12-10T09:00:00.000Z");
    assert.equal(refunded.refundedInPeriod, true);

    assert.deepEqual(
      report.boats.map((b) => [b.title, b.requests, b.bookings, b.cancelled, b.tripsValueCents, b.feeCents]),
      [
        ["Океанис 46", 4, 1, 0, 55000, 5000],
        ["Swift Trawler 44", 1, 1, 1, 0, 5000],
      ]
    );
    assert.deepEqual(
      report.owners.map((o) => [o.name, o.boats, o.requests, o.answered, o.declined, o.noAnswer, o.medianAnswerMinutes, o.ownerCancellations]),
      [
        ["Марко Петрович", 1, 4, 2, 1, 1, 75, 0],
        ["Adriatic DOO", 1, 1, 0, 0, 0, null, 1],
      ]
    );

    const english = await buildAdminReport(knex, DEC, "en");
    const firstEn = english.rows.find((r) => r.id === r1)!;
    assert.deepEqual([firstEn.boatTitle, firstEn.marina, firstEn.route], ["Oceanis 46", "Bar", "Petrovac"]);

    // A plain Strapi datetime column for the refund date works the same way.
    await knex.raw(`ALTER TABLE public.booking_requests ALTER COLUMN external_refund_completed_at TYPE timestamp(6) USING external_refund_completed_at AT TIME ZONE 'UTC'`);
    const naiveReport = await buildAdminReport(knex, DEC, "ru");
    assert.equal(naiveReport.rows.find((r) => r.id === r4)!.refundCompletedAt, "2026-12-10T09:00:00.000Z");
    assert.deepEqual(naiveReport.money, report.money);

    const all = await buildAdminReport(knex, { from: null, to: new Date("2027-02-01T00:00:00Z") }, "ru");
    assert.equal(all.requests.total, 8);
  } finally {
    await knex.destroy();
  }
});
