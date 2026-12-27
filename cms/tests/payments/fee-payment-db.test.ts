// Stage 3 — the Sharmar fee paid through Dodo, against a real PostgreSQL: one checkout per request and the same
// link on every click, the hold kept while paying, confirmation only by payment.succeeded (once, replay-safe),
// late payment that still fits, late payment whose time was taken (paid_conflict + refund mark), wrong amount,
// double payment, failed payment, refunds and disputes, and the e-mails after payment.
// Runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { deliverPendingMessages } from "../../src/api/booking-request/services/trip-confirmation.ts";
import {
  FeePaymentRejection,
  applyDodoEvent,
  dodoCheckoutBody,
  parseDodoEvent,
  paymentPageUrl,
  prepareDodoCheckout,
  recordDodoCheckout,
  reserveDodoPayment,
} from "../../src/api/payment/services/fee-payment.ts";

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
  "20261225100000-admin-closed-time.js",
  "20261225110000-boat-reviews.js",
  "20261226090000-dodo-fee-payments.js",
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
      people_count integer, owner_amount numeric, marketplace_fee_amount numeric, customer_total_amount numeric, currency varchar(16),
      created_at timestamp(6), viewed_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.experiences (
      id serial PRIMARY KEY, document_id varchar(255), locale varchar(255), title varchar(255), published_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_experience_lnk (id serial PRIMARY KEY, booking_request_id integer, experience_id integer);
    CREATE TABLE public.payments (
      id serial PRIMARY KEY, provider varchar(255), provider_intent_id varchar(255), amount_cents integer, currency varchar(255),
      status varchar(255), booking_request_id integer, booking_id integer, idempotency_key varchar(255), metadata jsonb,
      created_at timestamp(6), updated_at timestamp(6)
    );
    CREATE UNIQUE INDEX payments_idempotency_key_uq ON public.payments (idempotency_key) WHERE idempotency_key IS NOT NULL;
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
  await knex.raw(`
    ALTER TABLE public.booking_requests
      ADD COLUMN external_refund_status text NOT NULL DEFAULT 'none',
      ADD COLUMN external_refund_marked_at timestamptz,
      ADD COLUMN external_refund_completed_at timestamptz;
    ALTER TABLE public.boats ADD COLUMN locale varchar(255) DEFAULT 'en';
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test');
    INSERT INTO public.owner_profiles (id, first_name, last_name, phone, preferred_language) VALUES (1, 'Dima', 'Owner', '+38267000000', 'ru');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2);
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Swift Trawler 44', 2, false, 'rent', now()),
      (14, 'boat-doc-A', 'Europe/Podgorica', 'Swift Trawler 44', 2, false, 'rent', NULL);
    -- The Russian row of the same boat: a Russian guest reads this name, though the booking links the English row.
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at, locale) VALUES
      (15, 'boat-doc-A', 'Europe/Podgorica', 'Свифт Траулер 44', 2, false, 'rent', now(), 'ru');
    INSERT INTO public.experiences (id, document_id, locale, title, published_at) VALUES (29, 'route-b', 'en', 'Bigova', now());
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


// A request approved by the owner, waiting for the fee, with its time held until the payment deadline.
async function approved(knex: any, startInHours: number, o: { payInMinutes?: number; holdMinutes?: number; locale?: string } = {}) {
  const pay = o.payInMinutes ?? 60;
  const id = await addRequest(knex, {
    status: "approved_awaiting_payment",
    startInHours,
    payInMinutes: pay,
    holdMinutes: o.holdMinutes ?? pay,
    locale: o.locale,
  });
  return id;
}

async function tokenOf(knex: any, id: number): Promise<string> {
  return String((await knex.raw(`SELECT public_token FROM public.booking_requests WHERE id = ?`, [id])).rows[0].public_token);
}

let sessionSeq = 0;
// What the controller does around the Dodo call.
async function checkout(knex: any, id: number, now = NOW) {
  return knex.transaction(async (trx: any) => {
    const p = await prepareDodoCheckout(trx, await tokenOf(knex, id), now);
    if (p.kind === "reuse") return { ...p.checkout, reused: true, request: p.request };
    const rowId = await reserveDodoPayment(trx, p.request, now);
    sessionSeq += 1;
    const sessionId = `cks_test_${sessionSeq}`;
    const checkoutUrl = `https://test.checkout.dodopayments.com/session/${sessionId}`;
    await recordDodoCheckout(trx, rowId, { sessionId, checkoutUrl });
    return { paymentId: rowId, sessionId, checkoutUrl, reused: false, request: p.request };
  });
}

let hookSeq = 0;
async function hook(knex: any, type: string, data: Record<string, unknown>, now = NOW, webhookId?: string) {
  hookSeq += 1;
  const body = { business_id: "bus_test", type, timestamp: now.toISOString(), data };
  return knex.transaction((trx: any) => applyDodoEvent(trx, parseDodoEvent(webhookId ?? `wh_${hookSeq}`, body), body, now));
}

function paid(c: { paymentId: number; sessionId: string }, extra: Record<string, unknown> = {}) {
  return {
    payload_type: "Payment",
    payment_id: `pay_${c.sessionId}`,
    checkout_session_id: c.sessionId,
    status: "succeeded",
    total_amount: 5000,
    tax: 0,
    currency: "EUR",
    metadata: { sharmar_payment_row: String(c.paymentId) },
    ...extra,
  };
}

async function state(knex: any, id: number) {
  const r = (
    await knex.raw(
      `SELECT br.status, br.external_refund_status AS refund,
              (SELECT bk.status FROM public.bookings bk WHERE bk.booking_request_id = br.id ORDER BY bk.id DESC LIMIT 1) AS slot,
              (SELECT string_agg(p.status, ',' ORDER BY p.id) FROM public.payments p WHERE p.booking_request_id = br.id) AS payments,
              (SELECT string_agg(m.kind, ',' ORDER BY m.kind) FROM public.booking_trip_messages m WHERE m.booking_request_id = br.id) AS messages,
              (SELECT string_agg(e.reason, ',' ORDER BY e.id) FROM public.booking_request_events e
                WHERE e.booking_request_id = br.id AND e.reason LIKE 'dodo%') AS events
       FROM public.booking_requests br WHERE br.id = ?`,
      [id]
    )
  ).rows[0];
  return r;
}

async function rejects(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (e: any) => e instanceof FeePaymentRejection && e.code === code);
}

test("Dodo fee: checkout, confirmation, replays, late payment, conflicts, refunds, e-mails", { skip }, async () => {
  const knex = await setup();
  try {
    // ---- Checkout ----
    const a = await approved(knex, 30, { payInMinutes: 60, holdMinutes: 10, locale: "ru" });
    const first = await checkout(knex, a);
    assert.equal(first.reused, false);
    assert.equal(first.request.feeCents, 5000);
    assert.equal(first.request.currency, "eur");
    // The hold is extended to 30 minutes (deadline is 60 minutes away).
    assert.equal(first.request.holdUntil, plus(30 * MIN).toISOString().replace(".000", ""));
    const again = await checkout(knex, a);
    assert.equal(again.reused, true, "a double click gets the same link");
    assert.equal(again.checkoutUrl, first.checkoutUrl);
    assert.equal((await state(knex, a)).payments, "pending");

    const body = dodoCheckoutBody({ request: first.request, paymentId: first.paymentId, productId: "pdt_fee", returnUrl: "https://x/ret" });
    assert.deepEqual(body.product_cart, [{ product_id: "pdt_fee", quantity: 1, amount: 5000 }]);
    assert.equal((body.metadata as any).sharmar_payment_row, String(first.paymentId));
    assert.equal((body.customer as any).email.includes("@"), true);
    assert.equal(paymentPageUrl(SITE + "/", "ru", "tok en", true), `${SITE}/ru/payments/tok%20en?returned=1`);

    // Not payable: waiting for the owner, deadline over, hold gone, unknown token.
    const waiting = await addRequest(knex, { status: "pending_owner", startInHours: 40, dueInMinutes: 60 });
    await rejects(checkout(knex, waiting), "owner_approval_required");
    const late = await approved(knex, 50, { payInMinutes: -5, holdMinutes: 10 });
    await rejects(checkout(knex, late), "payment_window_over");
    const noHold = await approved(knex, 60, { payInMinutes: 30, holdMinutes: -1 });
    await rejects(checkout(knex, noHold), "hold_expired");
    await assert.rejects(
      knex.transaction((trx: any) => prepareDodoCheckout(trx, "no-such-token-123", NOW)),
      (e: any) => e.code === "booking_request_not_found"
    );

    // ---- payment.succeeded on time ----
    const r1 = await hook(knex, "payment.succeeded", paid(first), NOW, "wh_fixed_1");
    assert.equal(r1.result, "confirmed");
    let s = await state(knex, a);
    assert.equal(s.status, "confirmed");
    assert.equal(s.slot, "confirmed");
    assert.equal(s.payments, "succeeded");
    assert.equal(s.events, "dodo_payment_succeeded");
    assert.equal(s.messages, "guest_booking_paid,owner_booking_paid,owner_push_booking_paid");
    // Same delivery again, and a second event for the same payment: nothing changes.
    assert.equal((await hook(knex, "payment.succeeded", paid(first), NOW, "wh_fixed_1")).result, "replay");
    assert.equal((await hook(knex, "payment.succeeded", paid(first))).result, "already_recorded");
    assert.equal((await state(knex, a)).events, "dodo_payment_succeeded");
    await rejects(checkout(knex, a), "already_paid");

    // ---- Late payment, time still free ----
    const b = await approved(knex, 70, { payInMinutes: 30 });
    const cb = await checkout(knex, b);
    await knex.raw(`UPDATE public.booking_requests SET status = 'payment_expired' WHERE id = ?`, [b]);
    await knex.raw(`UPDATE public.bookings SET status = 'expired' WHERE booking_request_id = ?`, [b]);
    assert.equal((await hook(knex, "payment.succeeded", paid(cb))).result, "confirmed_late");
    s = await state(knex, b);
    assert.equal(s.status, "confirmed");
    assert.equal(s.slot, "confirmed");
    assert.equal(s.events, "dodo_payment_succeeded_late");

    // ---- Late payment, time taken meanwhile by another guest (on the other language row of the same boat) ----
    const c = await approved(knex, 90, { payInMinutes: 30 });
    const cc = await checkout(knex, c);
    await knex.raw(`UPDATE public.booking_requests SET status = 'payment_expired' WHERE id = ?`, [c]);
    await knex.raw(`UPDATE public.bookings SET status = 'expired' WHERE booking_request_id = ?`, [c]);
    const other = await addRequest(knex, { status: "confirmed", startInHours: 91, slotStatus: "confirmed", boat: 14 });
    assert.ok(other);
    const rc = await hook(knex, "payment.succeeded", paid(cc));
    assert.equal(rc.result, "paid_conflict");
    assert.equal(rc.detail, "time_taken");
    s = await state(knex, c);
    assert.equal(s.status, "paid_conflict");
    assert.equal(s.slot, "expired");
    assert.equal(s.refund, "required");
    assert.equal(s.payments, "succeeded");
    assert.equal(s.messages, "admin_paid_conflict,guest_paid_conflict");

    // ---- Late payment, time closed by the admin ----
    const d = await approved(knex, 120, { payInMinutes: 30 });
    const cd = await checkout(knex, d);
    await knex.raw(`UPDATE public.booking_requests SET status = 'payment_expired' WHERE id = ?`, [d]);
    await knex.raw(`UPDATE public.bookings SET status = 'expired' WHERE booking_request_id = ?`, [d]);
    await knex.raw(`INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason) VALUES (13, ?, ?, 'repair')`, [
      naive(plus(119 * HOUR)),
      naive(plus(130 * HOUR)),
    ]);
    assert.equal((await hook(knex, "payment.succeeded", paid(cd))).detail, "time_closed");

    // ---- Late payment next to busy time: a trip from another calendar needs the turnaround, owner-closed time does not ----
    await knex.raw(`ALTER TABLE public.boat_blackouts DROP CONSTRAINT IF EXISTS boat_blackouts_closed_by_check`);
    await knex.raw(`ALTER TABLE public.boat_blackouts ADD CONSTRAINT boat_blackouts_closed_by_check CHECK (closed_by IN ('owner', 'admin', 'calendar'))`);
    const lateNextTo = async (startInHours: number, closedBy: string) => {
      const id = await approved(knex, startInHours, { payInMinutes: 30 });
      const c = await checkout(knex, id);
      await knex.raw(`UPDATE public.booking_requests SET status = 'payment_expired' WHERE id = ?`, [id]);
      await knex.raw(`UPDATE public.bookings SET status = 'expired' WHERE booking_request_id = ?`, [id]);
      // Busy until 30 minutes before the trip starts.
      await knex.raw(`INSERT INTO public.boat_blackouts (boat_id, start_utc, end_utc, reason, closed_by) VALUES (13, ?, ?, 'busy', ?)`, [
        naive(plus((startInHours - 3) * HOUR)),
        naive(plus(startInHours * HOUR - 30 * MIN)),
        closedBy,
      ]);
      return hook(knex, "payment.succeeded", paid(c));
    };
    assert.equal((await lateNextTo(200, "calendar")).detail, "time_closed");
    assert.equal((await lateNextTo(230, "owner")).result, "confirmed_late");

    // ---- Wrong amount: never confirms ----
    const e = await approved(knex, 150, { payInMinutes: 30 });
    const ce = await checkout(knex, e);
    const re = await hook(knex, "payment.succeeded", paid(ce, { total_amount: 100 }));
    assert.equal(re.result, "needs_review");
    s = await state(knex, e);
    assert.equal(s.status, "approved_awaiting_payment");
    assert.equal(s.payments, "succeeded_needs_review");
    assert.equal(s.messages, "admin_payment_review");
    // Tax added on top of the fee is fine.
    const f = await approved(knex, 170, { payInMinutes: 30 });
    const cf = await checkout(knex, f);
    assert.equal((await hook(knex, "payment.succeeded", paid(cf, { total_amount: 6050, tax: 1050 }))).result, "confirmed");

    // ---- Paid for a request the owner declined ----
    const g = await approved(knex, 190, { payInMinutes: 30 });
    const cg = await checkout(knex, g);
    await knex.raw(`UPDATE public.booking_requests SET status = 'cancelled' WHERE id = ?`, [g]);
    const rg = await hook(knex, "payment.succeeded", paid(cg));
    assert.equal(rg.detail, "request_not_open");
    assert.equal((await state(knex, g)).refund, "required");

    // ---- Failed payment closes the checkout; the next click makes a new one ----
    const h = await approved(knex, 210, { payInMinutes: 30 });
    const ch = await checkout(knex, h);
    assert.equal((await hook(knex, "payment.failed", paid(ch, { status: "failed" }))).result, "payment_closed");
    const ch2 = await checkout(knex, h);
    assert.equal(ch2.reused, false);
    assert.notEqual(ch2.paymentId, ch.paymentId);
    // A second successful payment for an already paid request.
    assert.equal((await hook(knex, "payment.succeeded", paid(ch2))).result, "confirmed");
    assert.equal((await hook(knex, "payment.succeeded", paid(ch, { payment_id: "pay_second" }))).detail, "double_payment");
    assert.match(String((await state(knex, h)).payments), /succeeded,succeeded_needs_review|succeeded_needs_review,succeeded/);

    // ---- Unknown payment ----
    assert.equal((await hook(knex, "payment.succeeded", { payment_id: "pay_unknown", total_amount: 5000, currency: "EUR" })).result, "orphan");

    // ---- Refunds and disputes never confirm; refund.succeeded completes the mark ----
    const rr = await hook(knex, "refund.succeeded", {
      payload_type: "Refund",
      refund_id: "ref_1",
      payment_id: `pay_${cc.sessionId}`,
      amount: 5000,
      currency: "EUR",
      is_partial: false,
      status: "succeeded",
    });
    assert.equal(rr.result, "refund_completed");
    s = await state(knex, c);
    assert.equal(s.refund, "completed");
    assert.equal(s.status, "paid_conflict");
    const rd = await hook(knex, "dispute.opened", { payload_type: "Dispute", dispute_id: "dsp_1", payment_id: `pay_${first.sessionId}`, amount: "5000" });
    assert.equal(rd.result, "dispute_recorded");
    s = await state(knex, a);
    assert.equal(s.status, "confirmed");
    assert.match(String(s.messages), /admin_payment_dispute/);
    const events = (await knex.raw(`SELECT result FROM public.dodo_webhook_events ORDER BY id`)).rows.map((x: any) => x.result);
    assert.ok(events.includes("confirmed") && events.includes("orphan:payment_not_found"));

    // ---- E-mails after payment ----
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
    const guest = sent.find((m) => m.subject.startsWith("Бронь подтверждена"));
    assert.ok(guest, "guest gets the confirmation in Russian");
    assert.match(guest.subject, /Свифт Траулер 44/, "the boat is named in the guest's language");
    assert.match(guest.text, /Комиссия Sharmar 50 EUR получена/);
    assert.match(guest.text, /Контакты владельца: Dima Owner, телефон \+38267000000, email owner@example\.test/);
    assert.match(guest.text, /Оплатите владельцу во время поездки: 500 EUR/);
    const owner = sent.find((m) => m.subject.startsWith("Новая оплаченная бронь") && m.text.includes("guest1@example.test"));
    assert.ok(owner, "owner gets the guest contacts");
    const conflict = sent.find((m) => m.subject.startsWith("Payment received, but the booking is not confirmed"));
    assert.ok(conflict);
    assert.doesNotMatch(conflict.subject + conflict.text, /Свифт/, "an English guest reads the English name");
    assert.match(conflict.text, /refund the fee of 50 EUR/);
    const admin = sent.filter((m) => m.to === "admin@example.test");
    assert.ok(admin.some((m) => /нужен возврат/.test(m.subject) && /время уже занято или закрыто/.test(m.text)));
    assert.ok(admin.some((m) => /спор/.test(m.subject)));
    assert.ok(admin.some((m) => /проверить/.test(m.subject) && /сумма или валюта/.test(m.text)));
  } finally {
    await knex.destroy();
  }
});
