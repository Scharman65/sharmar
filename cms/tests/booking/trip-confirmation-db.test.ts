// Pre-trip confirmation (D6) against a real PostgreSQL: who is asked and when, retries, alerts,
// answers from the links and the guest cancellation. Runs only with SHARMAR_PG_TEST_URL
// pointing to a disposable database (it drops and recreates the public schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { hashOwnerToken } from "../../src/utils/internalSecret.ts";
import {
  TripRejection,
  deliverPendingMessages,
  enqueueOwnerNotOpenedAlerts,
  enqueueSilenceAlerts,
  loadTripSettings,
  respondToTrip,
  runTripConfirmationCycle,
  tripLinkToken,
  viewTripByToken,
} from "../../src/api/booking-request/services/trip-confirmation.ts";
import {
  PushRejection,
  parseSubscription,
  pushToOwner,
  removeSubscription,
  saveSubscription,
} from "../../src/api/booking-request/services/owner-push.ts";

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
];

const SECRET = "test-app-key";
const ADMIN = "admin@example.test";
const SITE = "https://preview.example.test";
const HOUR = 3_600_000;
const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000);
const plus = (ms: number) => new Date(NOW.getTime() + ms);

type Sent = { to: string; subject: string; text: string; key: string };

function recorder(fail: (to: string) => boolean = () => false) {
  const sent: Sent[] = [];
  const send = async (m: { to: string; subject: string; text: string }, key: string) => {
    if (fail(m.to)) return "failed" as const;
    sent.push({ ...m, key });
    return "sent" as const;
  };
  return { sent, send };
}

const deps = (now: Date, send: any) => ({ now, send, siteUrl: SITE, adminEmail: ADMIN, secret: SECRET });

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
  // The new migrations are safe to run twice, in order.
  for (const name of MIGRATIONS.slice(-3)) await require(`../../database/migrations/${name}`).up(knex);

  await knex.raw(`
    INSERT INTO public.up_users (id, email) VALUES (2, 'owner@example.test');
    INSERT INTO public.owner_profiles (id, first_name, last_name, phone, whatsapp_number, preferred_language)
      VALUES (1, 'Марко', 'Петрович', '+38267000001', '+38267000002', 'ru');
    INSERT INTO public.owner_profiles_user_lnk (owner_profile_id, user_id) VALUES (1, 2);
    INSERT INTO public.locations (id, name) VALUES (1, 'Budva Marina');
    INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at) VALUES
      (13, 'boat-doc-A', 'Europe/Podgorica', 'Oceanis 46.', 2, false, 'rent', now()),
      (20, 'boat-doc-B', 'Europe/Podgorica', 'Swift Trawler 44', 2, false, 'rent', now());
    INSERT INTO public.boats_home_marina_lnk (boat_id, location_id) VALUES (13, 1), (20, 1);
  `);
  return knex;
}

async function addTrip(
  knex: any,
  opts: { status: string; startInHours: number; boat?: number; email?: string | null; locale?: string; slotStatus?: string }
): Promise<number> {
  const start = plus(opts.startInHours * HOUR);
  const end = new Date(start.getTime() + 4 * HOUR);
  const token = (Math.random().toString(16).slice(2) + "0123456789abcdef").slice(0, 16) + "deadbeef";
  const res = await knex.raw(
    `INSERT INTO public.booking_requests
       (status, public_token, full_name, email, phone, guest_locale, people_count, owner_amount,
        marketplace_fee_amount, currency, start_datetime, end_datetime, booking_mode)
     VALUES (?, ?, 'Anna Guest', ?, '+38269111222', ?, 4, 400, 50, 'EUR', ?, ?, 'request')
     RETURNING id`,
    [opts.status, token, opts.email === undefined ? "guest@example.test" : opts.email, opts.locale ?? "en", start, end]
  );
  const id = Number(res.rows[0].id);
  await knex.raw(
    `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency, booking_request_id, expires_at)
     VALUES (?, ?, ?, ?, 0, 'EUR', ?, ?)`,
    [opts.boat ?? 13, start.toISOString(), end.toISOString(), opts.slotStatus ?? "confirmed", id,
     (opts.slotStatus ?? "confirmed") === "hold" ? plus(2 * HOUR).toISOString() : null]
  );
  return id;
}

const messages = async (knex: any, id: number) =>
  (
    await knex.raw(`SELECT kind, status, attempts FROM public.booking_trip_messages WHERE booking_request_id = ? ORDER BY id`, [id])
  ).rows;

test("pre-trip confirmation flow", { skip }, async (t) => {
  const knex = await setup();
  try {
    const settings = await loadTripSettings(knex);
    assert.deepEqual(settings, { askHours: 24, alertHours: 6, notOpenedMinutes: 30 });

    const A = await addTrip(knex, { status: "confirmed", startInHours: 20, locale: "ru" });
    const B = await addTrip(knex, { status: "confirmed", startInHours: 30 });
    const C = await addTrip(knex, { status: "approved_awaiting_payment", startInHours: 10, slotStatus: "hold" });
    const D = await addTrip(knex, { status: "confirmed", startInHours: 3, boat: 20 });
    const E = await addTrip(knex, { status: "confirmed", startInHours: 12, boat: 20, email: null });
    const F = await addTrip(knex, { status: "confirmed", startInHours: 18, boat: 20, email: "fail@example.test" });

    const r1 = recorder((to) => to === "fail@example.test");
    const first = await runTripConfirmationCycle(knex, deps(NOW, r1.send));

    await t.test("only paid trips inside 24 hours are asked", async () => {
      assert.equal(first.created, 4);
      const ids = (await knex.raw(`SELECT booking_request_id FROM public.booking_trip_confirmations ORDER BY 1`)).rows.map(
        (r: any) => Number(r.booking_request_id)
      );
      assert.deepEqual(ids, [A, D, E, F].sort((x, y) => x - y));
      assert.equal((await messages(knex, B)).length, 0);
      assert.equal((await messages(knex, C)).length, 0);
    });

    await t.test("owner and guest get their own language, details and link", async () => {
      const owner = r1.sent.find((m) => m.to === "owner@example.test" && m.text.includes("Oceanis 46"));
      assert.ok(owner);
      assert.match(owner.subject, /^Подтвердите выход: Oceanis 46, SH-/);
      assert.ok(!owner.subject.includes("46."), "boat title loses the trailing full stop");
      assert.match(owner.text, /Здравствуйте, Марко Петрович!/);
      assert.match(owner.text, /Anna Guest, телефон \+38269111222, email guest@example\.test/);
      assert.match(owner.text, /время Черногории/);
      const ownerLink = `${SITE}/ru/trip/${tripLinkToken(SECRET, "owner", A)}`;
      assert.ok(owner.text.includes(ownerLink));
      const stored = (await knex.raw(`SELECT owner_token_hash, guest_token_hash FROM public.booking_trip_confirmations WHERE booking_request_id = ?`, [A])).rows[0];
      assert.equal(stored.owner_token_hash, hashOwnerToken(tripLinkToken(SECRET, "owner", A)));

      const guest = r1.sent.find((m) => m.to === "guest@example.test" && m.text.includes("Oceanis 46"));
      assert.ok(guest);
      assert.match(guest.subject, /^Ждём вас: Oceanis 46/);
      assert.match(guest.text, /Budva Marina/);
      assert.match(guest.text, /Марко Петрович, телефон \+38267000001, WhatsApp \+38267000002, email owner@example\.test/);
      assert.match(guest.text, /комиссия Sharmar 50 EUR не возвращается/);
      assert.ok(guest.text.includes(`${SITE}/ru/trip/${tripLinkToken(SECRET, "guest", A)}`));
      assert.equal(new Set(r1.sent.map((m) => m.key)).size, r1.sent.length, "one idempotency key per message");
    });

    await t.test("missing guest e-mail and failed sends are recorded", async () => {
      assert.deepEqual(await messages(knex, E), [
        { kind: "owner_request", status: "sent", attempts: 0 + 1 },
        { kind: "guest_request", status: "no_address", attempts: 0 },
        // Push is not configured in this run → skipped, never blocks the e-mails.
        { kind: "owner_push_trip", status: "skipped", attempts: 0 },
      ]);
      assert.deepEqual((await messages(knex, F))[1], { kind: "guest_request", status: "pending", attempts: 1 });
    });

    await t.test("a second run sends nothing twice and retries only after 5 minutes", async () => {
      const before = r1.sent.length;
      const again = await runTripConfirmationCycle(knex, deps(plus(60_000), r1.send));
      assert.equal(again.created, 0);
      assert.equal(r1.sent.length, before);
      assert.equal((await messages(knex, F))[1].attempts, 1);
      for (let i = 1; i <= 4; i += 1) await runTripConfirmationCycle(knex, deps(plus(i * 6 * 60_000), r1.send));
      assert.deepEqual((await messages(knex, F))[1], { kind: "guest_request", status: "failed", attempts: 5 });
      assert.equal(r1.sent.length, before);
    });

    await t.test("owner silence: admin alert 6 hours before, after at least one hour", async () => {
      assert.equal(await enqueueSilenceAlerts(knex, NOW, settings), 0, "D entered the window just now");
      const r2 = recorder();
      await runTripConfirmationCycle(knex, deps(plus(61 * 60_000), r2.send));
      const alert = r2.sent.find((m) => m.to === ADMIN);
      assert.ok(alert);
      assert.match(alert.subject, /^ТРЕВОГА: владелец не подтвердил выход — SH-/);
      assert.match(alert.text, /Swift Trawler 44/);
      assert.equal(r2.sent.filter((m) => m.to === ADMIN).length, 1, "only D is within 6 hours");
      await runTripConfirmationCycle(knex, deps(plus(70 * 60_000), r2.send));
      assert.equal(r2.sent.filter((m) => m.to === ADMIN).length, 1, "the alert is sent once");
    });

    const ownerA = tripLinkToken(SECRET, "owner", A);
    const guestA = tripLinkToken(SECRET, "guest", A);
    const respond = (token: string, action: any, note?: string, now = NOW) =>
      knex.transaction((trx: any) => respondToTrip(trx, token, action, note, now));
    const rejects = (p: Promise<unknown>, code: string) =>
      assert.rejects(p, (e: unknown) => e instanceof TripRejection && e.code === code);

    await t.test("the link page shows the trip for the right person", async () => {
      const v = await viewTripByToken(knex, ownerA, NOW);
      assert.equal(v?.role, "owner");
      assert.equal(v?.status, "upcoming");
      assert.equal(v?.fee_amount, null);
      assert.equal(v?.lang, "ru");
      const g = await viewTripByToken(knex, guestA, NOW);
      assert.equal(g?.role, "guest");
      assert.equal(g?.fee_amount, 50);
      assert.equal(g?.lang, "ru");
      assert.equal(await viewTripByToken(knex, "x".repeat(43), NOW), null);
      assert.equal(await viewTripByToken(knex, "bad token", NOW), null);
    });

    await t.test("owner answers: confirm, problem needs a note and alerts the admin, problem is final", async () => {
      assert.equal((await respond(ownerA, "confirm")).idempotent, false);
      assert.equal((await respond(ownerA, "confirm")).idempotent, true);
      await rejects(respond(ownerA, "cancel"), "invalid_action");
      await rejects(respond(ownerA, "problem", "   "), "problem_note_required");
      const res = await respond(ownerA, "problem", "Двигатель в ремонте");
      assert.equal(res.view.owner_response, "problem");
      assert.equal((await knex.raw(`SELECT status FROM public.booking_requests WHERE id = ?`, [A])).rows[0].status, "confirmed");
      await rejects(respond(ownerA, "confirm"), "answer_already_final");
      const r3 = recorder();
      await deliverPendingMessages(knex, { ...deps(NOW, r3.send), settings, onlyBookingRequestId: A });
      assert.equal(r3.sent.length, 1);
      assert.match(r3.sent[0].subject, /^ТРЕВОГА: владелец сообщил о проблеме/);
      assert.match(r3.sent[0].text, /Что пишет владелец: Двигатель в ремонте/);
    });

    await t.test("guest cancels: no refund, the boat time is free again, owner and admin are told", async () => {
      const guestD = tripLinkToken(SECRET, "guest", D);
      assert.equal((await respond(guestD, "confirm")).view.guest_response, "confirmed");
      const res = await respond(guestD, "cancel");
      assert.equal(res.view.status, "cancelled");
      const br = (await knex.raw(`SELECT status, cancellation_reason FROM public.booking_requests WHERE id = ?`, [D])).rows[0];
      assert.deepEqual(br, { status: "cancelled", cancellation_reason: "guest_cancelled_pre_trip" });
      const slot = (await knex.raw(`SELECT status FROM public.bookings WHERE booking_request_id = ?`, [D])).rows[0];
      assert.equal(slot.status, "cancelled");
      const ev = (await knex.raw(`SELECT actor, from_status, to_status, reason, details FROM public.booking_request_events WHERE booking_request_id = ?`, [D])).rows;
      assert.deepEqual(ev, [{ actor: "client", from_status: "confirmed", to_status: "cancelled", reason: "guest_cancelled_pre_trip", details: { fee_refunded: false } }]);
      // The freed time can be booked again.
      await knex.raw(
        `INSERT INTO public.bookings (boat_id, slot_start_utc, slot_end_utc, status, deposit_rate, currency)
         SELECT boat_id, slot_start_utc, slot_end_utc, 'confirmed', 0, 'EUR' FROM public.bookings WHERE booking_request_id = ?`,
        [D]
      );
      assert.equal((await respond(guestD, "cancel")).idempotent, true);
      await rejects(respond(guestD, "confirm"), "answer_already_final");
      await rejects(respond(tripLinkToken(SECRET, "owner", D), "confirm"), "booking_not_active");

      const r4 = recorder();
      await deliverPendingMessages(knex, { ...deps(NOW, r4.send), settings, onlyBookingRequestId: D });
      assert.equal(r4.sent.length, 2);
      assert.ok(r4.sent.some((m) => m.to === "owner@example.test" && m.subject.startsWith("Гость отменил поездку: Swift Trawler 44")));
      assert.ok(r4.sent.some((m) => m.to === ADMIN && m.subject.startsWith("Гость отменил поездку — SH-")));
    });

    await t.test("after the start the links only show the trip", async () => {
      const guestE = tripLinkToken(SECRET, "guest", E);
      const later = plus(13 * HOUR);
      assert.equal((await viewTripByToken(knex, guestE, later))?.status, "started");
      await rejects(respond(guestE, "cancel", undefined, later), "trip_already_started");
    });

    await t.test("queued requests for a trip that was cancelled meanwhile are skipped", async () => {
      const G = await addTrip(knex, { status: "confirmed", startInHours: 15, boat: 13 });
      await runTripConfirmationCycle(knex, deps(NOW, async () => "failed" as const));
      await knex.raw(`UPDATE public.booking_requests SET status = 'cancelled' WHERE id = ?`, [G]);
      const r5 = recorder();
      await deliverPendingMessages(knex, { ...deps(plus(6 * 60_000), r5.send), settings, onlyBookingRequestId: G });
      assert.equal(r5.sent.length, 0);
      assert.deepEqual((await messages(knex, G)).map((m: any) => m.status), ["skipped", "skipped", "skipped"]);
    });

    await t.test("owner has not opened a new request: one admin alert with WhatsApp / Viber / call", async () => {
      const MIN = 60_000;
      const naive = (d: Date) => d.toISOString();
      const pending = async (createdAgoMin: number, dueInMin: number, startInHours: number, viewed = false) => {
        const id = await addTrip(knex, { status: "pending_owner", startInHours, boat: 13, slotStatus: "hold", locale: "en" });
        await knex.raw(
          `UPDATE public.booking_requests
           SET created_at = (?::timestamptz AT TIME ZONE 'UTC'), owner_response_due_at = (?::timestamptz AT TIME ZONE 'UTC'),
               viewed_at = CASE WHEN ? THEN (?::timestamptz AT TIME ZONE 'UTC') ELSE NULL END
           WHERE id = ?`,
          [naive(plus(-createdAgoMin * MIN)), naive(plus(dueInMin * MIN)), viewed, naive(NOW), id]
        );
        await knex.raw(`UPDATE public.bookings SET expires_at = ? WHERE booking_request_id = ?`, [plus(dueInMin * MIN).toISOString(), id]);
        return id;
      };
      const late = await pending(40, 360, 100);          // 40 min, nobody opened → alert
      const opened = await pending(40, 360, 108, true);  // opened → nothing
      const short = await pending(21, 60, 116);          // 81-min window, a quarter is ~20 min → alert already
      const fresh = await pending(10, 360, 124);         // too early
      const changed = await pending(40, 360, 132);       // will be opened before the e-mail goes out

      assert.equal(await enqueueOwnerNotOpenedAlerts(knex, NOW, settings), 3);
      assert.equal(await enqueueOwnerNotOpenedAlerts(knex, NOW, settings), 0, "once per request");
      const kinds = async (id: number) => (await messages(knex, id)).map((m: any) => m.kind);
      assert.deepEqual(await kinds(late), ["admin_owner_not_opened"]);
      assert.deepEqual(await kinds(short), ["admin_owner_not_opened"]);
      assert.deepEqual(await kinds(opened), []);
      assert.deepEqual(await kinds(fresh), []);

      await knex.raw(`UPDATE public.booking_requests SET viewed_at = (now() AT TIME ZONE 'UTC') WHERE id = ?`, [changed]);
      const r6 = recorder();
      for (const id of [late, short, changed]) {
        await deliverPendingMessages(knex, { ...deps(NOW, r6.send), settings, onlyBookingRequestId: id });
      }
      assert.equal(r6.sent.length, 2);
      assert.deepEqual((await messages(knex, changed))[0].status, "skipped");
      const alert = r6.sent[0];
      assert.equal(alert.to, ADMIN);
      assert.match(alert.subject, /^Владелец не открыл заявку — SH-/);
      assert.match(alert.text, /WhatsApp: https:\/\/wa\.me\/38267000002\?text=/);
      assert.match(alert.text, /Viber: viber:\/\/chat\?number=%2B38267000001&draft=/);
      assert.match(alert.text, /Позвонить: \+38267000001/);
      // The owner reads Russian (owner profile), whatever the guest's language.
      assert.match(alert.text, /Здравствуйте! Это Sharmar\. Новая заявка SH-/);
      assert.ok(alert.text.includes(`${SITE}/ru/owner-dashboard`));
      const waText = decodeURIComponent(alert.text.match(/wa\.me\/\d+\?text=(\S+)/)![1]);
      assert.match(waText, /^Здравствуйте! Это Sharmar\./);
      assert.doesNotMatch(waText, /guest@example|\+38269111222/, "no guest contacts before payment");
    });

    await t.test("push: only browser push services, at most 10 devices, gone devices switched off", async () => {
      const P256 = "B" + "A".repeat(86);
      const AUTH = "abcdefghijklmnopqrstuv";
      const sub = (n: number, host = "fcm.googleapis.com") => ({ endpoint: `https://${host}/fcm/send/dev-${n}`, keys: { p256dh: P256, auth: AUTH } });
      for (const bad of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://googleapis.com.evil.io/x", "https://user:pw@fcm.googleapis.com/x"]) {
        assert.throws(() => parseSubscription({ endpoint: bad, keys: { p256dh: P256, auth: AUTH } }), (e: unknown) => e instanceof PushRejection);
      }
      assert.throws(() => parseSubscription({ endpoint: sub(1).endpoint, keys: { p256dh: "x", auth: AUTH } }), PushRejection);
      assert.ok(parseSubscription(sub(1, "web.push.apple.com")));
      for (let i = 1; i <= 10; i += 1) await saveSubscription(knex, 2, parseSubscription(sub(i)), "ru", "UA");
      await saveSubscription(knex, 2, parseSubscription(sub(1)), "ru", "UA again"); // same device again: fine
      await assert.rejects(saveSubscription(knex, 2, parseSubscription(sub(11)), "ru", "UA"), (e: unknown) => e instanceof PushRejection && e.code === "too_many_devices");
      for (let i = 3; i <= 10; i += 1) assert.equal(await removeSubscription(knex, 2, sub(i).endpoint), 1);
      assert.equal(await removeSubscription(knex, 99, sub(1).endpoint), 0, "only the owner's own device");

      const results: Record<string, "sent" | "gone" | "failed"> = { [sub(1).endpoint]: "sent", [sub(2).endpoint]: "gone" };
      const r = await pushToOwner(knex, 2, { title: "t", body: "b", url: "https://x", tag: "t" }, async (s) => results[s.endpoint]);
      assert.deepEqual(r, { devices: 2, delivered: 1, failed: 0 });
      const rows = (await knex.raw(`SELECT endpoint, disabled_at IS NOT NULL AS off, last_success_at IS NOT NULL AS ok FROM public.owner_push_subscriptions WHERE user_id = 2 AND endpoint IN (?, ?) ORDER BY id`, [sub(1).endpoint, sub(2).endpoint])).rows;
      assert.deepEqual(rows.map((x: any) => [x.off, x.ok]), [[false, true], [true, false]]);
      for (let i = 0; i < 5; i += 1) await pushToOwner(knex, 2, { title: "t", body: "b", url: "https://x", tag: "t" }, async () => "failed");
      assert.equal((await knex.raw(`SELECT count(*)::int AS n FROM public.owner_push_subscriptions WHERE user_id = 2 AND disabled_at IS NULL`)).rows[0].n, 0, "5 failures in a row switch a device off");
      await saveSubscription(knex, 2, parseSubscription(sub(1)), "ru", "UA"); // switched on again by the owner
    });

    await t.test("push through the outbox: trip reminder and new request, owner language, no guest contacts", async () => {
      const pushed: Array<{ endpoint: string; payload: any }> = [];
      const push = async (s: { endpoint: string }, payload: any) => {
        pushed.push({ endpoint: s.endpoint, payload });
        return "sent" as const;
      };
      await knex.raw(`INSERT INTO public.boats (id, document_id, timezone, title, owner_user_id, instant_booking, listing_type, published_at)
                       VALUES (21, 'boat-doc-C', 'Europe/Podgorica', 'Oceanis 46', 2, false, 'rent', now())`);
      const T = await addTrip(knex, { status: "confirmed", startInHours: 9, boat: 21 });
      await runTripConfirmationCycle(knex, { ...deps(NOW, recorder().send), push } as any);
      const tripPush = pushed.find((p) => p.payload.title.includes("Подтвердите выход"));
      assert.ok(tripPush, "trip push sent");
      assert.equal(tripPush.payload.url, `${SITE}/ru/trip/${tripLinkToken(SECRET, "owner", T)}`);
      assert.match(tripPush.payload.body, /^Oceanis 46, /);
      assert.doesNotMatch(JSON.stringify(tripPush.payload), /guest@example|38269111222|Anna/);
      assert.equal((await messages(knex, T)).find((m: any) => m.kind === "owner_push_trip").status, "sent");

      const MIN = 60_000;
      const N = await addTrip(knex, { status: "pending_owner", startInHours: 140, boat: 21, slotStatus: "hold" });
      await knex.raw(
        `UPDATE public.booking_requests SET created_at = (?::timestamptz AT TIME ZONE 'UTC'), owner_response_due_at = (?::timestamptz AT TIME ZONE 'UTC') WHERE id = ?`,
        [NOW.toISOString(), plus(120 * MIN).toISOString(), N]
      );
      await knex.raw(`UPDATE public.bookings SET expires_at = ? WHERE booking_request_id = ?`, [plus(120 * MIN).toISOString(), N]);
      await knex.raw(`INSERT INTO public.booking_trip_messages (booking_request_id, kind) VALUES (?, 'owner_push_new_request')`, [N]);
      pushed.length = 0;
      await deliverPendingMessages(knex, { ...deps(NOW, recorder().send), settings, push, onlyBookingRequestId: N } as any);
      assert.equal(pushed.length, 1);
      assert.match(pushed[0].payload.title, /^Новая заявка — SH-/);
      assert.match(pushed[0].payload.body, /Ответьте до /);
      assert.equal(pushed[0].payload.url, `${SITE}/ru/owner-dashboard`);

      // No device at all → no_address, nothing breaks.
      await knex.raw(`UPDATE public.owner_push_subscriptions SET disabled_at = now() WHERE user_id = 2`);
      const M = await addTrip(knex, { status: "confirmed", startInHours: 15, boat: 21 });
      await runTripConfirmationCycle(knex, { ...deps(NOW, recorder().send), push } as any);
      assert.equal((await messages(knex, M)).find((m: any) => m.kind === "owner_push_trip").status, "no_address");
    });

    await t.test("two runs at the same moment send each message once", async () => {
      const H = await addTrip(knex, { status: "confirmed", startInHours: 23.5, boat: 20 });
      const sent: string[] = [];
      const slow = async (m: { to: string }, key: string) => {
        await new Promise((r) => setTimeout(r, 50));
        sent.push(key);
        return "sent" as const;
      };
      await Promise.all([
        runTripConfirmationCycle(knex, deps(plus(80 * 60_000), slow)),
        runTripConfirmationCycle(knex, deps(plus(80 * 60_000), slow)),
      ]);
      const keys = (
        await knex.raw(`SELECT id FROM public.booking_trip_messages WHERE booking_request_id = ? AND kind NOT LIKE 'owner_push_%'`, [H])
      ).rows.map(
        (r: any) => `sharmar-trip-message-${r.id}`
      );
      assert.equal(keys.length, 2);
      for (const k of keys) assert.equal(sent.filter((s) => s === k).length, 1);
    });
  } finally {
    await knex.destroy();
  }
});
