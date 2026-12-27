// Guest reviews (stage E, 25.12.2026) against a real PostgreSQL: invitation after the trip, the signed link,
// one review per trip, the owner's single answer, hiding by the admin, the catalogue average.
// Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { deliverPendingMessages, runExpiryCycle } from "../../src/api/booking-request/services/trip-confirmation.ts";
import {
  adminReviews,
  adminSetHidden,
  boatReviews,
  ownerReply,
  ownerReviews,
  reviewIdFromToken,
  reviewSummaries,
  reviewToken,
  submitReview,
  viewInvite,
} from "../../src/api/review/services/reviews.ts";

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
  "20261225090000-expiry-guest-notices.js",
  "20261225110000-boat-reviews.js",
];

const SITE = "https://preview.example.test";
const SECRET = "test-app-key";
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
      owner_user_id integer, instant_booking boolean, listing_type varchar(255), published_at timestamp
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
  for (const name of MIGRATIONS) await require(`../../database/migrations/${name}`).up(knex);
  // Safe to run twice.
  await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex);
  // Invitations only for trips that end after this moment: put it two days back so the tests can use past trips.
  await knex.raw(`UPDATE public.booking_lifecycle_settings SET value = to_jsonb(?::text) WHERE key = 'review_invites_since'`, [
    plus(-48 * HOUR).toISOString(),
  ]);
  await knex.raw(`ALTER TABLE public.boats ADD COLUMN locale varchar(255) DEFAULT 'en', ADD COLUMN created_by_id integer, ADD COLUMN slug varchar(255)`);
  await knex.raw(`
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test'), (3, 'other@example.test');
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', now()),
      (14, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', NULL),
      (20, 'boat-doc-B', 'Europe/Podgorica', 'Swift Trawler 44', 3, false, 'rent', now());
    INSERT INTO public.experiences (id, document_id, locale, title, published_at) VALUES (29, 'route-p', 'en', 'Petrovac', now());
    UPDATE public.boats SET slug = 'oceanis-46' WHERE document_id = 'boat-doc-A';
  `);
  return knex;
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

// A paid trip: request confirmed, slot confirmed.
async function trip(knex: any, startInHours: number, o: { boat?: number; locale?: string; status?: string } = {}) {
  return addRequest(knex, { status: o.status ?? "confirmed", startInHours, slotStatus: "confirmed", boat: o.boat, locale: o.locale });
}

test("guest reviews: invitation, link, one review, owner answer, admin hiding, average", { skip }, async () => {
  const knex = await setup();
  try {
    // Trips are 6 h long. Ended 14 h ago → invitation. Ended 2 h ago → too early for the e-mail.
    // Ended before review_invites_since → never invited. Cancelled → never.
    const done = await trip(knex, -20, { locale: "ru" });
    const fresh = await trip(knex, -8);
    const old = await trip(knex, -80);
    const cancelled = await trip(knex, -40, { status: "guest_cancelled_pre_trip" });
    const future = await trip(knex, 30);

    const cycle = await runExpiryCycle(knex, NOW);
    assert.equal(cycle.reviewInvites, 1);
    assert.equal((await runExpiryCycle(knex, plus(MIN))).reviewInvites, 0, "never twice");
    const queued = (await knex.raw(`SELECT booking_request_id FROM public.booking_trip_messages WHERE kind = 'guest_review_invite'`)).rows;
    assert.deepEqual(queued.map((r: any) => Number(r.booking_request_id)), [done]);

    const sent: any[] = [];
    await deliverPendingMessages(knex, {
      now: NOW,
      send: async (m: any) => {
        sent.push(m);
        return "sent";
      },
      siteUrl: SITE,
      adminEmail: "admin@example.test",
      secret: SECRET,
      settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
    });
    const mail = sent.find((m) => m.subject.startsWith("Как прошла прогулка"));
    assert.ok(mail, "Russian invitation e-mail");
    assert.equal(mail.subject, "Как прошла прогулка на Oceanis 46?");
    const token = reviewToken(SECRET, done);
    assert.ok(mail.text.includes(`${SITE}/ru/review/${token}`));
    assert.ok(!mail.text.includes("Guest"), "first name only");

    // The link: a number alone or a forged signature opens nothing.
    assert.equal(reviewIdFromToken(SECRET, token), done);
    assert.equal(reviewIdFromToken(SECRET, `${done}`), null);
    assert.equal(reviewIdFromToken(SECRET, token.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), null);
    assert.equal(reviewIdFromToken("other-key", token), null);
    await assert.rejects(viewInvite(knex, SECRET, `${fresh}.xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, "en"), { code: "review_link_invalid" });

    const view = await viewInvite(knex, SECRET, token, "ru", NOW);
    assert.equal(view.state, "open");
    assert.equal(view.boat_title, "Oceanis 46");
    assert.equal(view.boat_slug, "oceanis-46");
    assert.equal(view.guest_name, "Anna");
    assert.equal((await viewInvite(knex, SECRET, reviewToken(SECRET, future), "en", NOW)).state, "too_early");
    assert.equal((await viewInvite(knex, SECRET, reviewToken(SECRET, cancelled), "en", NOW)).state, "not_eligible");
    assert.equal((await viewInvite(knex, SECRET, reviewToken(SECRET, done), "en", plus(61 * 24 * HOUR))).state, "too_late");
    // A trip before the invitation date can still be reviewed by its link (just no e-mail).
    assert.equal((await viewInvite(knex, SECRET, reviewToken(SECRET, old), "en", NOW)).state, "open");

    await assert.rejects(submitReview(knex, SECRET, token, { rating: 0, body: "x" }, NOW), { code: "rating_required" });
    await assert.rejects(submitReview(knex, SECRET, token, { rating: "4.5", body: "x" }, NOW), { code: "rating_required" });
    await assert.rejects(submitReview(knex, SECRET, reviewToken(SECRET, future), { rating: 5, body: "" }, NOW), {
      code: "review_too_early",
    });
    const review = await submitReview(knex, SECRET, token, { rating: 5, body: "  Отличный капитан!\u0007\n\n\n\nВернёмся.  " }, NOW);
    assert.equal(review.rating, 5);
    assert.equal(review.body, "Отличный капитан!\n\nВернёмся.");
    assert.equal(review.guest_name, "Anna");
    await assert.rejects(submitReview(knex, SECRET, token, { rating: 1, body: "again" }, NOW), { code: "already_reviewed" });
    assert.equal((await viewInvite(knex, SECRET, token, "ru", NOW)).state, "reviewed");
    await submitReview(knex, SECRET, reviewToken(SECRET, fresh), { rating: 2, body: "" }, NOW);
    await submitReview(knex, SECRET, reviewToken(SECRET, old), { rating: 4, body: "ok" }, NOW);

    // A review written before the e-mail went out: the queued invitation is skipped.
    await knex.raw(`DELETE FROM public.booking_trip_messages`);
    await knex.raw(
      `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at) VALUES (?, 'guest_review_invite', now())`,
      [fresh]
    );
    const again: any[] = [];
    const counts = await deliverPendingMessages(knex, {
      now: NOW,
      send: async (m: any) => {
        again.push(m);
        return "sent";
      },
      siteUrl: SITE,
      adminEmail: "admin@example.test",
      secret: SECRET,
      settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
    });
    assert.equal(again.length, 0);
    assert.equal(counts.skipped, 1);

    // Catalogue: average over visible reviews of the logical boat.
    assert.deepEqual((await reviewSummaries(knex, ["boat-doc-A", "boat-doc-B"])).get("boat-doc-A"), { average: 3.7, count: 3 });
    assert.equal((await reviewSummaries(knex, ["boat-doc-B"])).get("boat-doc-B"), undefined);

    // Owner: sees reviews of his boats only, answers once.
    assert.equal((await ownerReviews(knex, 2)).length, 3);
    assert.equal((await ownerReviews(knex, 3)).length, 0);
    await assert.rejects(ownerReply(knex, { userId: 3, reviewId: review.id, text: "Спасибо!" }), { code: "review_not_found" });
    await assert.rejects(ownerReply(knex, { userId: 2, reviewId: review.id, text: " " }), { code: "reply_required" });
    const replied = await ownerReply(knex, { userId: 2, reviewId: review.id, text: "Спасибо, ждём снова!", now: NOW });
    assert.equal(replied.owner_reply, "Спасибо, ждём снова!");
    await assert.rejects(ownerReply(knex, { userId: 2, reviewId: review.id, text: "Ещё раз" }), { code: "already_replied" });

    // Admin: hides with a reason (gone from the boat page and the average), shows again.
    const low = (await adminReviews(knex)).find((r) => r.rating === 2)!;
    await assert.rejects(adminSetHidden(knex, { reviewId: low.id, hidden: true, reason: "" }), { code: "reason_required" });
    const hidden = await adminSetHidden(knex, { reviewId: low.id, hidden: true, reason: "оскорбления" });
    assert.equal(hidden.boat_document_id, "boat-doc-A");
    await assert.rejects(adminSetHidden(knex, { reviewId: low.id, hidden: true, reason: "ещё" }), { code: "already_hidden_or_missing" });
    const page = await boatReviews(knex, "boat-doc-A");
    assert.equal(page.count, 2);
    assert.equal(page.average, 4.5);
    assert.ok(page.reviews.every((r: any) => r.id !== low.id));
    assert.ok(page.reviews.every((r: any) => !("hidden" in r)));
    const top = page.reviews.find((r: any) => r.id === review.id)!;
    assert.equal(top.owner_reply, "Спасибо, ждём снова!");
    assert.match(String(top.trip_month), /^\d{4}-\d{2}$/);
    const listed = (await adminReviews(knex)).find((r) => r.id === low.id)!;
    assert.equal(listed.hidden, true);
    assert.equal(listed.hidden_reason, "оскорбления");
    await adminSetHidden(knex, { reviewId: low.id, hidden: false, reason: null });
    assert.equal((await boatReviews(knex, "boat-doc-A")).count, 3);
  } finally {
    await knex.destroy();
  }
});
