// Admin "Requests and bookings" against a real PostgreSQL: list, "needs attention", search, and the three
// admin actions with their journal and notifications. Runs only with SHARMAR_PG_TEST_URL pointing to a
// disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  AdminBookingRejection,
  applyAdminAction,
  attentionReasons,
  getAdminBooking,
  listAdminBookings,
  parseAdminAction,
  referenceHex,
} from "../../src/api/admin-dashboard/services/admin-bookings.ts";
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
  // The card reads the latest bank refund link (27.12.2026).
  "20261228100000-refund-bank-requests.js",
];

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
  // The new migration is safe to run twice.
  await require(`../../database/migrations/${MIGRATIONS[MIGRATIONS.length - 1]}`).up(knex);

  await knex.raw(`
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test');
    INSERT INTO public.owner_profiles (id, first_name, last_name, phone, whatsapp_number, preferred_language)
      VALUES (1, 'Марко', 'Петрович', '067 000 001', NULL, 'ru');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2);
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', now());
    INSERT INTO public.experiences (id, title) VALUES (29, 'Петровац');
  `);
  return knex;
}

let seq = 0;
async function addRequest(
  knex: any,
  opts: {
    status: string;
    startInHours: number;
    createdMinutesAgo?: number;
    dueInHours?: number | null;
    viewed?: boolean;
    slotStatus?: string | null;
    email?: string;
    phone?: string;
  }
): Promise<{ id: number; token: string }> {
  seq += 1;
  const token = `${(0xa0000000 + seq).toString(16)}-0000-4000-8000-000000000000`;
  const start = plus(opts.startInHours * HOUR);
  const end = new Date(start.getTime() + 6 * HOUR);
  const created = plus(-(opts.createdMinutesAgo ?? 60) * MIN);
  const res = await knex.raw(
    `INSERT INTO public.booking_requests
       (status, public_token, full_name, email, phone, guest_locale, people_count, owner_amount, marketplace_fee_amount,
        customer_total_amount, currency, start_datetime, end_datetime, booking_mode, owner_response_due_at,
        created_at, viewed_at)
     VALUES (?, ?, 'Тест Клиент', ?, ?, 'ru', 2, 500, 50, 550, 'EUR', ?, ?, 'request', ?, ?, ?)
     RETURNING id`,
    [
      opts.status,
      token,
      opts.email ?? `guest${seq}@example.test`,
      opts.phone ?? "+382 67 000 016",
      naive(start),
      naive(end),
      opts.dueInHours === null || opts.dueInHours === undefined ? null : naive(plus(opts.dueInHours * HOUR)),
      naive(created),
      opts.viewed ? naive(plus(-5 * MIN)) : null,
    ]
  );
  const id = Number(res.rows[0].id);
  await knex.raw(`INSERT INTO public.booking_requests_boat_lnk (booking_request_id, boat_id) VALUES (?, 13)`, [id]);
  await knex.raw(`INSERT INTO public.booking_requests_experience_lnk (booking_request_id, experience_id) VALUES (?, 29)`, [id]);
  if (opts.slotStatus !== null) {
    const slotStatus = opts.slotStatus ?? "hold";
    await knex.raw(
      `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, booking_request_id, expires_at)
       VALUES (13, ?, ?, ?, 0, 'EUR', ?, ?)`,
      [start.toISOString(), end.toISOString(), slotStatus, id, slotStatus === "hold" ? plus((opts.dueInHours ?? 2) * HOUR).toISOString() : null]
    );
  }
  return { id, token };
}

const act = (knex: any, id: number, action: any, now = NOW) =>
  knex.transaction((trx: any) => applyAdminAction(trx, id, action, { now, notOpenedMinutes: 30 }));

const events = async (knex: any, id: number) =>
  (await knex.raw(`SELECT from_status, to_status, actor, reason, details FROM public.booking_request_events WHERE booking_request_id = ? ORDER BY id`, [id])).rows;

const messages = async (knex: any, id: number) =>
  (await knex.raw(`SELECT kind, status FROM public.booking_trip_messages WHERE booking_request_id = ? ORDER BY id`, [id])).rows;

test("pure rules: attention reasons, search reference, action parsing", () => {
  const base = {
    status: "pending_owner",
    createdAt: plus(-40 * MIN),
    viewedAt: null,
    ownerResponseDueAt: plus(20 * HOUR),
    tripStart: plus(48 * HOUR),
    tripEnd: plus(54 * HOUR),
    ownerResponse: null,
    ownerRespondedAt: null,
    lastAdminContactAt: null,
    failedMessages: 0,
  };
  assert.deepEqual(attentionReasons(base, NOW, 30), ["owner_not_opened"]);
  assert.deepEqual(attentionReasons({ ...base, createdAt: plus(-10 * MIN) }, NOW, 30), []);
  assert.deepEqual(attentionReasons({ ...base, lastAdminContactAt: plus(-1 * MIN) }, NOW, 30), []);
  assert.deepEqual(attentionReasons({ ...base, viewedAt: plus(-1 * MIN), ownerResponseDueAt: plus(5 * HOUR) }, NOW, 30), ["owner_deadline_soon"]);
  // A short answer window: a quarter of it is less than 30 minutes.
  assert.deepEqual(
    attentionReasons({ ...base, createdAt: plus(-20 * MIN), ownerResponseDueAt: plus(40 * MIN) }, NOW, 30),
    ["owner_not_opened", "owner_deadline_soon"]
  );
  const problem = { ...base, status: "confirmed", viewedAt: plus(-1 * HOUR), ownerResponse: "problem", ownerRespondedAt: plus(-30 * MIN) };
  assert.deepEqual(attentionReasons(problem, NOW, 30), ["owner_problem"]);
  assert.deepEqual(attentionReasons({ ...problem, lastAdminContactAt: plus(-5 * MIN) }, NOW, 30), []);
  assert.deepEqual(attentionReasons({ ...base, status: "paid_conflict", viewedAt: NOW }, NOW, 30), ["paid_conflict"]);
  assert.deepEqual(attentionReasons({ ...base, status: "confirmed", viewedAt: NOW, failedMessages: 1 }, NOW, 30), ["message_failed"]);
  assert.deepEqual(
    attentionReasons({ ...base, status: "confirmed", viewedAt: NOW, failedMessages: 1, tripEnd: plus(-1 * HOUR) }, NOW, 30),
    []
  );
  // A fee refund the admin promised stays red, even on a closed booking, until Dodo confirms it.
  assert.deepEqual(attentionReasons({ ...base, status: "cancelled", viewedAt: NOW, externalRefundStatus: "required" }, NOW, 30), [
    "refund_required",
  ]);
  assert.deepEqual(attentionReasons({ ...base, status: "cancelled", viewedAt: NOW, externalRefundStatus: "completed" }, NOW, 30), []);
  // A refund to a bank account: the reason follows the IBAN link.
  const bank = { ...base, status: "cancelled", viewedAt: NOW, externalRefundStatus: "required" };
  assert.deepEqual(attentionReasons({ ...bank, refundBankStatus: "requested", refundBankExpiresAt: plus(HOUR) }, NOW, 30), ["refund_bank_waiting"]);
  assert.deepEqual(attentionReasons({ ...bank, refundBankStatus: "requested", refundBankExpiresAt: plus(-HOUR) }, NOW, 30), ["refund_bank_expired"]);
  assert.deepEqual(attentionReasons({ ...bank, refundBankStatus: "submitted" }, NOW, 30), ["refund_bank_transfer"]);
  assert.deepEqual(attentionReasons({ ...bank, refundBankStatus: "cancelled" }, NOW, 30), ["refund_required"]);

  assert.equal(referenceHex("SH-B4C9907E"), "b4c9907e");
  assert.equal(referenceHex("b4c9"), "b4c9");
  assert.equal(referenceHex("Тест"), null);

  assert.equal(parseAdminAction({ action: "cancel", reason: "ok" }), null, "reason too short");
  assert.deepEqual(parseAdminAction({ action: "cancel", reason: "Владелец продал лодку" }), {
    action: "cancel",
    reason: "Владелец продал лодку",
    refundNeeded: null,
  });
  assert.equal(parseAdminAction({ action: "extend_deadline", reason: "Позвонил", hours: 8 }), null);
  assert.deepEqual(parseAdminAction({ action: "extend_deadline", reason: "Позвонил", hours: 12 }), {
    action: "extend_deadline",
    reason: "Позвонил",
    hours: 12,
  });
  assert.equal(parseAdminAction({ action: "approve", reason: "нельзя" }), null);
});

test("admin bookings on PostgreSQL", { skip }, async (t) => {
  const knex = await setup();
  try {
    const notOpened = await addRequest(knex, { status: "pending_owner", startInHours: 72, dueInHours: 20, createdMinutesAgo: 45 });
    const fresh = await addRequest(knex, { status: "pending_owner", startInHours: 100, dueInHours: 23, createdMinutesAgo: 5 });
    const approved = await addRequest(knex, { status: "approved_awaiting_payment", startInHours: 30, viewed: true });
    const instant = await addRequest(knex, { status: "awaiting_payment", startInHours: 40, viewed: true });
    const paid = await addRequest(knex, { status: "confirmed", startInHours: 50, viewed: true, slotStatus: "confirmed", phone: "+382 69 123 456" });
    const closed = await addRequest(knex, { status: "owner_expired", startInHours: 10, slotStatus: "expired" });
    const legacy = await addRequest(knex, { status: "pending", startInHours: 10, slotStatus: null });

    await t.test("list: groups, attention, search", async () => {
      const all = await listAdminBookings(knex, { filter: "all", now: NOW, notOpenedMinutes: 30 });
      assert.equal(all.counts.all, 7);
      assert.equal(all.counts.awaiting_owner, 2);
      assert.equal(all.counts.awaiting_payment, 2);
      assert.equal(all.counts.confirmed, 1);
      assert.equal(all.counts.closed, 1);
      assert.equal(all.counts.other, 1);
      assert.equal(all.counts.attention, 1);

      const attention = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(attention.items.map((r) => r.id), [notOpened.id]);
      const row = attention.items[0];
      assert.deepEqual(row.attention, ["owner_not_opened"]);
      assert.match(row.reference, /^SH-[0-9A-F]{8}$/);
      assert.equal(row.boatTitle, "Oceanis 46");
      assert.equal(row.routeTitle, "Петровац");
      assert.equal(row.money.total, 550);
      assert.equal(row.owner.name, "Марко Петрович");

      const awaitingOwner = await listAdminBookings(knex, { filter: "awaiting_owner", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(awaitingOwner.items.map((r) => r.id).sort(), [notOpened.id, fresh.id].sort());

      const byRef = await listAdminBookings(knex, { filter: "all", q: row.reference, now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(byRef.items.map((r) => r.id), [notOpened.id]);
      const byPhone = await listAdminBookings(knex, { filter: "all", q: "069123456", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(byPhone.items.map((r) => r.id), [paid.id]);
      const other = await listAdminBookings(knex, { filter: "other", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(other.items.map((r) => r.id), [legacy.id]);
      const closedList = await listAdminBookings(knex, { filter: "closed", now: NOW, notOpenedMinutes: 30 });
      assert.deepEqual(closedList.items.map((r) => r.id), [closed.id]);
    });

    await t.test("card: contact links in the owner's language, allowed actions", async () => {
      const card = await getAdminBooking(knex, notOpened.id, { now: NOW, notOpenedMinutes: 30, siteUrl: "https://preview.example.test" });
      assert.ok(card);
      assert.match(card!.contact.whatsappUrl || "", /^https:\/\/wa\.me\/38267000001\?text=/);
      assert.match(card!.contact.viberUrl || "", /^viber:\/\/chat\?number=%2B38267000001&draft=/);
      assert.match(card!.contact.text || "", /^Здравствуйте! Это Sharmar\. Новая заявка SH-/);
      assert.deepEqual(card!.actions, {
        cancel: true,
        extendDeadline: true,
        contactedOwner: true,
        refundChoiceRequired: false,
        requestIban: false,
        revealIban: false,
        markIbanPaid: false,
      });
      assert.equal(card!.refundBank, null);
      const closedCard = await getAdminBooking(knex, closed.id, { now: NOW, notOpenedMinutes: 30, siteUrl: null });
      assert.deepEqual(closedCard!.actions, {
        cancel: false,
        extendDeadline: false,
        contactedOwner: false,
        refundChoiceRequired: false,
        requestIban: false,
        revealIban: false,
        markIbanPaid: false,
      });
      const paidCard = await getAdminBooking(knex, paid.id, { now: NOW, notOpenedMinutes: 30, siteUrl: null });
      assert.equal(paidCard!.actions.refundChoiceRequired, true);
    });

    await t.test("contacted_owner clears 'not opened' and is journaled", async () => {
      await act(knex, notOpened.id, { action: "contacted_owner", reason: "Позвонил в WhatsApp, обещал ответить" });
      const ev = (await events(knex, notOpened.id)).at(-1);
      assert.equal(ev.actor, "admin");
      assert.equal(ev.reason, "admin_contacted_owner");
      assert.equal(ev.from_status, "pending_owner");
      assert.equal(ev.to_status, "pending_owner");
      assert.equal(ev.details.admin_reason, "Позвонил в WhatsApp, обещал ответить");
      const attention = await listAdminBookings(knex, { filter: "attention", now: plus(1 * MIN), notOpenedMinutes: 30 });
      assert.equal(attention.items.length, 0);
    });

    await t.test("extend_deadline moves the answer time and the hold, capped 6 hours before the trip", async () => {
      const r = await act(knex, notOpened.id, { action: "extend_deadline", reason: "Владелец в море до вечера", hours: 24 });
      assert.equal(r.ownerResponseDueAt, plus(44 * HOUR).toISOString());
      const row = (await knex.raw(`SELECT ${"to_char(owner_response_due_at, 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')"} AS due FROM public.booking_requests WHERE id = ?`, [notOpened.id])).rows[0];
      assert.equal(new Date(row.due).toISOString(), plus(44 * HOUR).toISOString());
      const slot = (await knex.raw(`SELECT expires_at FROM public.bookings WHERE booking_request_id = ?`, [notOpened.id])).rows[0];
      assert.equal(new Date(slot.expires_at).toISOString(), plus(44 * HOUR).toISOString());
      // 44 h + 24 h would pass the trip (72 h) minus 6 h: capped at 66 h.
      const capped = await act(knex, notOpened.id, { action: "extend_deadline", reason: "Ещё раз", hours: 24 });
      assert.equal(capped.ownerResponseDueAt, plus(66 * HOUR).toISOString());
      const ev = (await events(knex, notOpened.id)).at(-1);
      assert.equal(ev.reason, "admin_extended_owner_deadline");
      assert.equal(ev.details.capped, true);
      await assert.rejects(
        act(knex, notOpened.id, { action: "extend_deadline", reason: "Больше нельзя", hours: 6 }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "deadline_not_extendable"
      );
      await assert.rejects(
        act(knex, approved.id, { action: "extend_deadline", reason: "Не ждёт владельца", hours: 6 }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "deadline_not_extendable"
      );
    });

    await t.test("cancel a request waiting for the owner: time freed, guest and owner told", async () => {
      const r = await act(knex, fresh.id, { action: "cancel", reason: "Гость попросил по телефону" });
      assert.equal(r.status, "cancelled");
      const br = (await knex.raw(`SELECT status, cancellation_reason, external_refund_status FROM public.booking_requests WHERE id = ?`, [fresh.id])).rows[0];
      assert.deepEqual(br, { status: "cancelled", cancellation_reason: "admin_cancelled", external_refund_status: "none" });
      const slot = (await knex.raw(`SELECT status FROM public.bookings WHERE booking_request_id = ?`, [fresh.id])).rows[0];
      assert.equal(slot.status, "cancelled");
      assert.deepEqual((await messages(knex, fresh.id)).map((m: any) => m.kind), [
        "guest_admin_cancelled",
        "owner_admin_cancelled",
        "owner_push_admin_cancelled",
      ]);
      const sent: Array<{ to: string; subject: string; text: string }> = [];
      await deliverPendingMessages(knex, {
        now: NOW,
        send: async (m) => {
          sent.push(m);
          return "sent";
        },
        siteUrl: "https://preview.example.test",
        adminEmail: "admin@example.test",
        secret: "s",
        settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
        onlyBookingRequestId: fresh.id,
      });
      const guest = sent.find((m) => m.to.startsWith("guest"));
      const owner = sent.find((m) => m.to === "owner@example.test");
      assert.ok(guest && owner);
      assert.match(guest!.subject, /^Бронирование отменено: Oceanis 46, SH-/);
      assert.match(guest!.text, /Вы ничего не оплачивали/);
      assert.doesNotMatch(guest!.text, /Гость попросил/, "the admin's reason stays internal");
      assert.match(owner!.subject, /^Заявка отменена: Oceanis 46, SH-/);
      assert.match(owner!.text, /снова свободно/);
      // No push device: the push is recorded as skipped (no VAPID in tests), not failed.
      const statuses = (await messages(knex, fresh.id)).map((m: any) => m.status);
      assert.deepEqual(statuses, ["sent", "sent", "skipped"]);
      await assert.rejects(
        act(knex, fresh.id, { action: "cancel", reason: "Второй раз" }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "booking_closed"
      );
    });

    await t.test("an unpaid instant booking is cancelled without telling the owner", async () => {
      await act(knex, instant.id, { action: "cancel", reason: "Дубль заявки гостя" });
      assert.deepEqual((await messages(knex, instant.id)).map((m: any) => m.kind), ["guest_admin_cancelled"]);
    });

    await t.test("a paid booking needs the refund choice; 'refund needed' marks it for the refunds list", async () => {
      await assert.rejects(
        act(knex, paid.id, { action: "cancel", reason: "Лодка сломалась" }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "refund_choice_required"
      );
      await act(knex, paid.id, { action: "cancel", reason: "Лодка сломалась", refundNeeded: true });
      const br = (await knex.raw(`SELECT status, cancellation_reason, external_refund_status FROM public.booking_requests WHERE id = ?`, [paid.id])).rows[0];
      assert.deepEqual(br, { status: "cancelled", cancellation_reason: "admin_cancelled_after_payment", external_refund_status: "required" });
      const slot = (await knex.raw(`SELECT status FROM public.bookings WHERE booking_request_id = ?`, [paid.id])).rows[0];
      assert.equal(slot.status, "cancelled");
      const ev = (await events(knex, paid.id)).at(-1);
      assert.equal(ev.details.refund_needed, true);
      const sent: Array<{ to: string; subject: string; text: string }> = [];
      await deliverPendingMessages(knex, {
        now: NOW,
        send: async (m) => {
          sent.push(m);
          return "sent";
        },
        siteUrl: "https://preview.example.test",
        adminEmail: null,
        secret: "s",
        settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
        onlyBookingRequestId: paid.id,
      });
      const guest = sent.find((m) => m.to.startsWith("guest"));
      assert.match(guest!.text, /Мы вернём сбор за бронирование 50 EUR на карту, которой вы платили/);
      assert.match(guest!.text, /Владельцу лодки ничего платить не нужно/);
      assert.doesNotMatch(guest!.text, /свяжется/);
      const owner = sent.find((m) => m.to === "owner@example.test");
      assert.match(owner!.subject, /^Бронь отменена: Oceanis 46, SH-/);
      assert.match(owner!.text, /Гость не придёт, выход в это время не нужен/);
      assert.doesNotMatch(owner!.text, /Отвечать на неё/);

      // Until Dodo confirms the refund, the booking stays in "Need attention", although it is closed.
      const waiting = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      const refundRow = waiting.items.find((r) => r.id === paid.id);
      assert.ok(refundRow, "the closed booking waiting for a refund is listed");
      assert.deepEqual(refundRow!.attention, ["refund_required"]);
      assert.equal(waiting.counts.attention, waiting.items.length);
      const confirmedOnly = await listAdminBookings(knex, { filter: "confirmed", now: NOW, notOpenedMinutes: 30 });
      assert.ok(!confirmedOnly.items.some((r) => r.id === paid.id), "it does not leak into the other active tabs");

      await knex.raw(`UPDATE public.booking_requests SET external_refund_status = 'completed' WHERE id = ?`, [paid.id]);
      const done = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      assert.ok(!done.items.some((r) => r.id === paid.id), "a completed refund leaves the list");
    });

    await t.test("a paid booking cancelled without a refund: the guest is told the fee stays", async () => {
      const kept = await addRequest(knex, { status: "confirmed", startInHours: 60, viewed: true, slotStatus: "confirmed" });
      await act(knex, kept.id, { action: "cancel", reason: "Гость сам попросил отменить", refundNeeded: false });
      const br = (await knex.raw(`SELECT external_refund_status FROM public.booking_requests WHERE id = ?`, [kept.id])).rows[0];
      assert.equal(br.external_refund_status, "none");
      const sent: Array<{ to: string; subject: string; text: string }> = [];
      await deliverPendingMessages(knex, {
        now: NOW,
        send: async (m) => {
          sent.push(m);
          return "sent";
        },
        siteUrl: "https://preview.example.test",
        adminEmail: null,
        secret: "s",
        settings: { askHours: 24, alertHours: 6, notOpenedMinutes: 30 },
        onlyBookingRequestId: kept.id,
      });
      const guest = sent.find((m) => m.to.startsWith("guest"));
      assert.match(guest!.text, /По правилам отмены сбор за бронирование не возвращается/);
      assert.doesNotMatch(guest!.text, /вернём/);
      const attention = await listAdminBookings(knex, { filter: "attention", now: NOW, notOpenedMinutes: 30 });
      assert.ok(!attention.items.some((r) => r.id === kept.id));
    });

    await t.test("a closed request cannot be cancelled or touched", async () => {
      await assert.rejects(
        act(knex, closed.id, { action: "cancel", reason: "Уже закрыта" }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "booking_closed"
      );
      await assert.rejects(
        act(knex, 999999, { action: "contacted_owner", reason: "Нет такой" }),
        (e: unknown) => e instanceof AdminBookingRejection && e.code === "booking_request_not_found"
      );
    });
  } finally {
    await knex.destroy();
  }
});
