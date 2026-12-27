// Fee refund to a bank account (27.12.2026) against a real PostgreSQL: the admin asks for the IBAN, the guest
// gives it once through the signed link, it is stored only encrypted, the admin shows it, marks the transfer
// done, and the account is erased 30 days later. The DB part runs only with SHARMAR_PG_TEST_URL pointing to a
// disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

import {
  RefundBankRejection,
  cleanHolder,
  decryptText,
  encryptText,
  formatIban,
  markRefundBankPaid,
  normalizeIban,
  purgeRefundBankData,
  refundBankKey,
  refundBankSummary,
  requestRefundBank,
  revealRefundBank,
  submitRefundBank,
  viewRefundBank,
} from "../../src/api/payment/services/refund-bank.ts";
import { getAdminBooking, listAdminBookings } from "../../src/api/admin-dashboard/services/admin-bookings.ts";
import { deliverPendingMessages } from "../../src/api/booking-request/services/trip-confirmation.ts";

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
];
const NEW_MIGRATION = "20261228100000-refund-bank-requests.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000);
const plus = (ms: number) => new Date(NOW.getTime() + ms);
const naive = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");
const KEY = crypto.randomBytes(32);
const SECRET = "test-app-key";
const IBAN = "ME25505000012345678951";

test("pure rules: IBAN check digits, holder, key formats, encryption", () => {
  assert.equal(normalizeIban("me25 5050 0001 2345 6789 51"), IBAN);
  assert.equal(normalizeIban("DE89-3704-0044-0532-0130-00"), "DE89370400440532013000");
  assert.equal(normalizeIban("DE89370400440532013001"), null, "wrong check digits");
  assert.equal(normalizeIban("ME25"), null);
  assert.equal(normalizeIban("4242424242424242"), null, "a card number is not an IBAN");
  assert.equal(normalizeIban(123), null);
  assert.equal(formatIban(IBAN), "ME25 5050 0001 2345 6789 51");
  assert.equal(cleanHolder("  Иван   Петров "), "Иван Петров");
  assert.equal(cleanHolder("12345"), null);
  assert.equal(cleanHolder("x"), null);

  assert.equal(refundBankKey({ REFUND_BANK_KEY: KEY.toString("hex") } as any)?.equals(KEY), true);
  assert.equal(refundBankKey({ REFUND_BANK_KEY: KEY.toString("base64") } as any)?.equals(KEY), true);
  assert.equal(refundBankKey({ REFUND_BANK_KEY: "short" } as any), null);
  assert.equal(refundBankKey({} as any), null);

  const stored = encryptText(KEY, IBAN);
  assert.ok(!stored.includes(IBAN) && !stored.includes("8951"));
  assert.notEqual(encryptText(KEY, IBAN), stored, "a new IV every time");
  assert.equal(decryptText(KEY, stored), IBAN);
  assert.throws(() => decryptText(crypto.randomBytes(32), stored), (e: unknown) => e instanceof RefundBankRejection && e.code === "refund_bank_data_unreadable");
  const parts = stored.split(".");
  parts[3] = Buffer.from("XX" + Buffer.from(parts[3], "base64url").toString("latin1").slice(2), "latin1").toString("base64url");
  assert.throws(() => decryptText(KEY, parts.join(".")), (e: unknown) => e instanceof RefundBankRejection);
});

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
      people_count integer, owner_amount numeric, marketplace_fee_amount numeric, customer_total_amount numeric,
      currency varchar(16), created_at timestamp(6), viewed_at timestamp(6),
      external_refund_status varchar(255) DEFAULT 'none', external_refund_marked_at timestamp(6),
      external_refund_completed_at timestamp(6)
    );
    CREATE TABLE public.booking_requests_boat_lnk (id serial PRIMARY KEY, booking_request_id integer, boat_id integer);
    CREATE TABLE public.experiences (id serial PRIMARY KEY, title varchar(255));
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
  // The real chain v4 → v8 of the message kinds is tested with its own migrations; here only v9 matters.
  await knex.raw(`ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v4`);
  await require(`../../database/migrations/${NEW_MIGRATION}`).up(knex);
  await require(`../../database/migrations/${NEW_MIGRATION}`).up(knex); // safe to run twice
  await knex.raw(`
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test');
    INSERT INTO public.owner_profiles (id, first_name, last_name, phone, whatsapp_number, preferred_language)
      VALUES (1, 'Марко', 'Петрович', '067 000 001', NULL, 'ru');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2);
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46', 2, false, 'rent', now());
    INSERT INTO public.experiences (id, title) VALUES (29, 'Петровац');
  `);
  return knex;
}

let seq = 0;
// A paid booking the admin cancelled with "refund needed", more than 30 days after the payment.
async function cancelledPaid(knex: any, refund = "required"): Promise<number> {
  seq += 1;
  const token = `${(0xb0000000 + seq).toString(16)}-0000-4000-8000-000000000000`;
  const start = plus((40 + seq * 10) * HOUR);
  const end = new Date(start.getTime() + 2 * HOUR);
  const id = Number(
    (
      await knex.raw(
        `INSERT INTO public.booking_requests
           (status, public_token, full_name, email, phone, guest_locale, people_count, owner_amount, marketplace_fee_amount,
            customer_total_amount, currency, start_datetime, end_datetime, booking_mode, cancellation_reason, external_refund_status, created_at)
         VALUES ('cancelled', ?, 'Тест Клиент', ?, '+382 67 000 016', 'ru', 2, 120, 12, 132, 'EUR', ?, ?, 'request',
                 'admin_cancelled_after_payment', ?, ?)
         RETURNING id`,
        [token, `guest${seq}@example.test`, naive(start), naive(end), refund, naive(plus(-40 * DAY))]
      )
    ).rows[0].id
  );
  await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, 13)`, [id]);
  await knex.raw(
    `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, booking_request_id)
     VALUES (13, ?, ?, 'cancelled', 0, 'EUR', ?)`,
    [start.toISOString(), end.toISOString(), id]
  );
  return id;
}

function mailbox() {
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  return {
    sent,
    deliver: (knex: any, id: number, now = NOW) =>
      deliverPendingMessages(knex, {
        now,
        send: async (m) => {
          sent.push(m);
          return "sent";
        },
        siteUrl: "https://preview.example.test",
        adminEmail: "admin@example.test",
        secret: SECRET,
        settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
        onlyBookingRequestId: id,
      }),
  };
}

const inTrx = (knex: any, fn: (trx: any) => Promise<any>) => knex.transaction(fn);
const rejects = (p: Promise<unknown>, code: string) =>
  assert.rejects(p, (e: unknown) => e instanceof RefundBankRejection && e.code === code, code);

test("bank refund on PostgreSQL", { skip }, async (t) => {
  const knex = await setup();
  try {
    const id = await cancelledPaid(knex);
    const box = mailbox();
    let token = "";

    await t.test("the admin asks for the IBAN: one signed link, e-mail to the guest, nothing usable stored", async () => {
      await rejects(inTrx(knex, (trx) => requestRefundBank(trx, id, { now: NOW, key: null, reason: "Dodo: прошло 30 дней" })), "refund_bank_key_missing");
      const noRefund = await cancelledPaid(knex, "none");
      await rejects(inTrx(knex, (trx) => requestRefundBank(trx, noRefund, { now: NOW, key: KEY, reason: "Не нужен" })), "refund_not_required");

      const r = await inTrx(knex, (trx) => requestRefundBank(trx, id, { now: NOW, key: KEY, reason: "Dodo: прошло 30 дней" }));
      assert.equal(r.expiresAt, plus(7 * DAY).toISOString());
      const ev = (await knex.raw(`SELECT actor, reason, details FROM public.booking_request_events WHERE booking_request_id = ? ORDER BY id DESC LIMIT 1`, [id])).rows[0];
      assert.equal(ev.actor, "admin");
      assert.equal(ev.reason, "admin_requested_refund_bank");

      const waiting = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(waiting.items.find((r) => r.id === id)?.attention, ["refund_bank_waiting"]);

      await box.deliver(knex, id);
      const mail = box.sent.find((m) => m.to === "guest1@example.test");
      assert.ok(mail, "the guest got the link");
      assert.match(mail!.subject, /^Возврат сбора: укажите банковский счёт, SH-/);
      assert.match(mail!.text, /сбор за бронирование 12 EUR/);
      assert.match(mail!.text, /ORNOVA WELLNESS DOO/);
      assert.match(mail!.text, /Мы никогда не спрашиваем данные карты/);
      const link = /https:\/\/preview\.example\.test\/ru\/refund\/(\S+)/.exec(mail!.text);
      assert.ok(link);
      token = decodeURIComponent(link![1]);
      const stored = JSON.stringify((await knex.raw(`SELECT * FROM public.refund_bank_requests WHERE booking_request_id = ?`, [id])).rows);
      assert.ok(!stored.includes(token.split(".")[1]), "the table holds no usable link");
    });

    await t.test("the link: a changed signature opens nothing; the guest sees the booking and the fee", async () => {
      const forged = token.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
      await rejects(viewRefundBank(knex, SECRET, forged, NOW), "refund_link_invalid");
      await rejects(viewRefundBank(knex, "other-secret", token, NOW), "refund_link_invalid");
      const view = await viewRefundBank(knex, SECRET, token, NOW);
      assert.equal(view.state, "open");
      assert.match(view.reference || "", /^SH-[0-9A-F]{8}$/);
      assert.equal(view.fee, 12);
      assert.equal(view.ibanLast4, null);
    });

    await t.test("the guest gives the account once; only the encrypted form and the last 4 characters are stored", async () => {
      await rejects(inTrx(knex, (trx) => submitRefundBank(trx, SECRET, token, { holder: "Тест Клиент", iban: "DE89370400440532013001" }, { now: NOW, key: KEY })), "invalid_iban");
      await rejects(inTrx(knex, (trx) => submitRefundBank(trx, SECRET, token, { holder: "1", iban: IBAN }, { now: NOW, key: KEY })), "invalid_holder");
      await rejects(inTrx(knex, (trx) => submitRefundBank(trx, SECRET, token, { holder: "Тест Клиент", iban: IBAN }, { now: NOW, key: null })), "refund_bank_key_missing");
      const r = await inTrx(knex, (trx) =>
        submitRefundBank(trx, SECRET, token, { holder: "Тест Клиент", iban: "me25 5050 0001 2345 6789 51" }, { now: NOW, key: KEY })
      );
      assert.equal(r.ibanLast4, "8951");
      const row = (await knex.raw(`SELECT * FROM public.refund_bank_requests WHERE booking_request_id = ?`, [id])).rows[0];
      assert.equal(row.status, "submitted");
      assert.equal(row.iban_last4, "8951");
      assert.equal(row.iban_country, "ME");
      const dump = JSON.stringify((await knex.raw(`SELECT * FROM public.refund_bank_requests`)).rows) +
        JSON.stringify((await knex.raw(`SELECT details FROM public.booking_request_events`)).rows);
      assert.ok(!dump.includes("5050000123") && !dump.includes("Тест Клиент\""), "no account or holder in the clear");
      await rejects(inTrx(knex, (trx) => submitRefundBank(trx, SECRET, token, { holder: "Другой", iban: IBAN }, { now: NOW, key: KEY })), "refund_link_used");
      assert.equal((await viewRefundBank(knex, SECRET, token, NOW)).state, "submitted");

      await box.deliver(knex, id);
      const admin = box.sent.find((m) => m.to === "admin@example.test");
      assert.ok(admin);
      assert.match(admin!.text, /заканчивается на 8951/);
      assert.ok(!admin!.text.includes("5050"), "the admin e-mail never carries the account");
    });

    await t.test("the card: status without the account; showing it is journaled; then 'transfer done'", async () => {
      const card = await getAdminBooking(knex, id, { now: NOW, notOpenedMinutes: 30, siteUrl: null });
      assert.equal(card!.refundBank!.status, "submitted");
      assert.deepEqual(card!.attention, ["refund_bank_transfer"], "now the admin has to transfer");
      assert.equal(card!.refundBank!.ibanLast4, "8951");
      assert.deepEqual(
        { request: card!.actions.requestIban, reveal: card!.actions.revealIban, paid: card!.actions.markIbanPaid },
        { request: true, reveal: true, paid: true }
      );
      assert.ok(!JSON.stringify(card).includes("5050"), "the card carries no account");

      await rejects(inTrx(knex, (trx) => revealRefundBank(trx, id, { key: null })), "refund_bank_key_missing");
      await rejects(inTrx(knex, (trx) => revealRefundBank(trx, id, { key: crypto.randomBytes(32) })), "refund_bank_data_unreadable");
      const shown = await inTrx(knex, (trx) => revealRefundBank(trx, id, { key: KEY }));
      assert.deepEqual(shown, { holder: "Тест Клиент", iban: "ME25 5050 0001 2345 6789 51" });
      const reveals = (await knex.raw(`SELECT details FROM public.booking_request_events WHERE reason = 'admin_revealed_refund_bank' AND booking_request_id = ?`, [id])).rows;
      assert.equal(reveals.length, 1);
      assert.ok(!JSON.stringify(reveals).includes("5050"));

      const done = await inTrx(knex, (trx) => markRefundBankPaid(trx, id, { now: NOW, reason: "Перевод из банка ORNOVA, реф. 123" }));
      assert.equal(done.paidAt, NOW.toISOString());
      const br = (await knex.raw(`SELECT external_refund_status FROM public.booking_requests WHERE id = ?`, [id])).rows[0];
      assert.equal(br.external_refund_status, "completed");
      await rejects(inTrx(knex, (trx) => markRefundBankPaid(trx, id, { now: NOW, reason: "Второй раз" })), "refund_bank_not_submitted");
      await rejects(inTrx(knex, (trx) => revealRefundBank(trx, id, { key: KEY })), "refund_bank_not_submitted");

      await box.deliver(knex, id);
      const paid = box.sent.find((m) => /^Сбор возвращён на ваш счёт/.test(m.subject));
      assert.ok(paid);
      assert.match(paid!.text, /заканчивается на 8951/);
      assert.ok(!paid!.text.includes("5050"));
      const attention = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      assert.ok(!attention.items.some((r) => r.id === id), "a finished refund is no longer red");
    });

    await t.test("the account is erased 30 days after the transfer, not before", async () => {
      assert.equal(await purgeRefundBankData(knex, plus(29 * DAY)), 0);
      assert.equal(await purgeRefundBankData(knex, plus(31 * DAY)), 1);
      const row = (await knex.raw(`SELECT holder_enc, iban_enc, iban_last4, purged_at FROM public.refund_bank_requests WHERE booking_request_id = ?`, [id])).rows[0];
      assert.equal(row.holder_enc, null);
      assert.equal(row.iban_enc, null);
      assert.equal(row.iban_last4, "8951", "the last 4 stay for the record");
      assert.ok(row.purged_at);
      const summary = await refundBankSummary(knex, id, plus(31 * DAY));
      assert.equal(summary!.dataErased, true);
    });

    await t.test("asking again replaces the link and erases a wrong account at once; links expire after 7 days", async () => {
      const other = await cancelledPaid(knex);
      const box2 = mailbox();
      await inTrx(knex, (trx) => requestRefundBank(trx, other, { now: NOW, key: KEY, reason: "Первая ссылка" }));
      await box2.deliver(knex, other);
      const first = decodeURIComponent(/\/ru\/refund\/(\S+)/.exec(box2.sent[0].text)![1]);
      await inTrx(knex, (trx) => submitRefundBank(trx, SECRET, first, { holder: "Тест Клиент", iban: "DE89370400440532013000" }, { now: NOW, key: KEY }));

      const later = plus(HOUR);
      await inTrx(knex, (trx) => requestRefundBank(trx, other, { now: later, key: KEY, reason: "Банк вернул перевод" }));
      const rows = (await knex.raw(`SELECT status, iban_enc FROM public.refund_bank_requests WHERE booking_request_id = ? ORDER BY id`, [other])).rows;
      assert.deepEqual(rows.map((r: any) => [r.status, r.iban_enc === null]), [["cancelled", true], ["requested", true]]);
      assert.equal((await viewRefundBank(knex, SECRET, first, later)).state, "cancelled");
      const queued = (await knex.raw(`SELECT status FROM public.booking_trip_messages WHERE booking_request_id = ? AND kind = 'guest_refund_bank_request'`, [other])).rows;
      assert.deepEqual(queued.map((r: any) => r.status), ["pending"], "a fresh e-mail for the new link");
      await box2.deliver(knex, other, later);
      const second = decodeURIComponent(/\/ru\/refund\/(\S+)/.exec(box2.sent.at(-1)!.text)![1]);
      assert.notEqual(second, first);

      const expired = plus(8 * DAY);
      assert.equal((await viewRefundBank(knex, SECRET, second, expired)).state, "expired");
      await rejects(
        inTrx(knex, (trx) => submitRefundBank(trx, SECRET, second, { holder: "Тест Клиент", iban: IBAN }, { now: expired, key: KEY })),
        "refund_link_expired"
      );
      const card = await getAdminBooking(knex, other, { now: expired, notOpenedMinutes: 30, siteUrl: null });
      assert.equal(card!.refundBank!.status, "expired");
      assert.deepEqual(card!.attention, ["refund_bank_expired"]);
      assert.equal(card!.actions.requestIban, true, "the admin can send a new link");
    });
  } finally {
    await knex.destroy();
  }
});
