// Calendar sync against a real PostgreSQL (26.12.2026): links, replacing closed time, conflicts with Sharmar
// bookings. The DB part runs only with SHARMAR_PG_TEST_URL pointing to a disposable database (drops the schema).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import {
  addBoatFeed,
  guardedLookup,
  isPublicAddress,
  listBoatFeeds,
  normalizeFeedUrl,
  refreshBoatFeedsIfStale,
  removeBoatFeed,
  runCalendarSyncCycle,
  syncFeed,
  type FetchText,
} from "../../src/api/booking/services/calendar-sync";
import { createOwnerBlackout, deleteBlackoutAs } from "../../src/api/booking/services/owner-blackouts";
import { exportCalendar, exportTokenFor, rotateExportToken } from "../../src/api/booking/services/calendar-export";
import { parseIcs } from "../../src/api/booking/services/ical-parse";
import { boatDocumentForRequest, calendarBusyOver, refreshBeforeDecision } from "../../src/api/booking/services/calendar-sync";

const require = createRequire(import.meta.url);
const url = process.env.SHARMAR_PG_TEST_URL;
const skip = !url ? "SHARMAR_PG_TEST_URL not set" : false;
const closedTimeMigration = require("../../database/migrations/20261225100000-admin-closed-time.js");
const migration = require("../../database/migrations/20261226130000-calendar-feeds.js");

const NOW = new Date("2027-06-01T08:00:00Z");
const FEED = "https://calendar.example.com/ical/boat.ics";

function cal(...events: Array<[string, string, string]>) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...events.flatMap(([uid, s, e]) => ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART:${s}`, `DTEND:${e}`, "SUMMARY:Ivan Petrov +38267000000", "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");
}

function fakeFetch(responses: Record<string, string | { code: any }>): FetchText & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (u: string) => {
    calls.push(u);
    const r = responses[u];
    if (r === undefined) return { ok: false, code: "feed_not_found" };
    if (typeof r === "string") return { ok: true, text: r };
    return { ok: false, code: r.code };
  }) as FetchText & { calls: string[] };
  fn.calls = calls;
  return fn;
}

test("links: https only, webcal read as https, no private hosts or credentials", () => {
  assert.deepEqual(normalizeFeedUrl("webcal://calendar.google.com/x/basic.ics"), { ok: true, url: "https://calendar.google.com/x/basic.ics" });
  assert.equal(normalizeFeedUrl("http://calendar.google.com/x.ics").ok, false);
  assert.deepEqual(normalizeFeedUrl("https://10.0.0.5/x.ics"), { ok: false, code: "feed_address_not_allowed" });
  assert.deepEqual(normalizeFeedUrl("https://[::1]/x.ics"), { ok: false, code: "feed_address_not_allowed" });
  assert.deepEqual(normalizeFeedUrl("https://localhost/x.ics"), { ok: false, code: "feed_address_not_allowed" });
  assert.deepEqual(normalizeFeedUrl("https://user:pw@example.com/x.ics"), { ok: false, code: "feed_url_invalid" });
  assert.deepEqual(normalizeFeedUrl("https://example.com:8443/x.ics"), { ok: false, code: "feed_url_invalid" });
  assert.equal(normalizeFeedUrl("not a url").ok, false);
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::ffff:10.0.0.1", "fd00::1", "fe80::1"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "91.98.125.132", "2a00:1450:4001::200e"]) assert.equal(isPublicAddress(ip), true, ip);
});

test("the connection's own lookup refuses a host name that resolves to a private address", async () => {
  const resolve = (host: string, _o: any, cb: any) =>
    cb(null, host === "evil.example" ? [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]);
  const lookup = guardedLookup(resolve as any);
  const call = (host: string) => new Promise<any>((done) => lookup(host, {}, (err: any, address: any) => done({ err, address })));
  assert.equal((await call("evil.example")).err.code, "SHARMAR_ADDRESS_NOT_ALLOWED");
  assert.equal((await call("good.example")).address, "93.184.216.34");
});

async function withDb(fn: (knex: any) => Promise<void>) {
  const knex = require("knex")({ client: "pg", connection: url, pool: { min: 0, max: 3 } });
  try {
    await knex.raw("drop schema public cascade; create schema public;");
    await knex.raw(`
      create table public.boats (id serial primary key, document_id varchar(255), locale varchar(255), published_at timestamp, timezone text, title text);
      create table public.booking_requests (id serial primary key, public_token text);
      create table public.bookings (id serial primary key, boat_id int references public.boats(id) on delete cascade,
        booking_request_id int, status text, slot_start_utc timestamptz, slot_end_utc timestamptz, expires_at timestamptz,
        turnaround_minutes int);
      create table public.booking_trip_messages (id serial primary key, booking_request_id int, kind text, created_at timestamptz,
        status text not null default 'pending', constraint booking_trip_messages_once_v1 unique (booking_request_id, kind));
      create table public.boat_blackouts (id serial primary key, boat_id int references public.boats(id) on delete cascade,
        start_utc timestamp not null, end_utc timestamp not null, reason text, created_at timestamptz,
        constraint boat_blackouts_time_check check (end_utc > start_utc));
      insert into public.boats (document_id, locale, published_at, timezone) values
        ('boat30', 'ru', null, 'Europe/Podgorica'), ('boat30', 'ru', now(), 'Europe/Podgorica'), ('boat30', 'en', now(), 'Europe/Podgorica');
      update public.boats set title = 'Тест Лодка 2';`);
    await closedTimeMigration.up(knex);
    await knex.transaction((trx: any) => migration.up(trx));
    await knex.transaction((trx: any) => migration.up(trx));
    await fn(knex);
  } finally {
    await knex.destroy();
  }
}

async function calendarRows(knex: any) {
  const r = await knex.raw(`select boat_id, external_uid, to_char(start_utc, 'YYYY-MM-DD"T"HH24:MI') s, to_char(end_utc, 'YYYY-MM-DD"T"HH24:MI') e
    from public.boat_blackouts where closed_by = 'calendar' order by start_utc`);
  return r.rows.map((x: any) => `${x.boat_id}|${x.external_uid}|${x.s}|${x.e}`);
}

test("a link brings closed time, is replaced on every read, survives a failed read and goes away when removed", { skip }, async () => {
  await withDb(async (knex) => {
    const added = await addBoatFeed(knex, { documentId: "boat30", url: FEED.replace("https", "webcal"), label: " Click&Boat ", createdBy: "owner" });
    assert.ok(added.ok);
    const feedId = (added as any).feed.id;
    assert.equal((added as any).feed.host, "calendar.example.com");
    assert.equal((added as any).feed.label, "Click&Boat");
    assert.deepEqual(await addBoatFeed(knex, { documentId: "boat30", url: FEED, createdBy: "admin" }), { ok: false, code: "feed_already_added" });
    assert.deepEqual(await addBoatFeed(knex, { documentId: "nope", url: FEED, createdBy: "owner" }), { ok: false, code: "boat_not_found" });

    const first = fakeFetch({ [FEED]: cal(["a", "20270610T080000Z", "20270610T120000Z"], ["b", "20270612T080000Z", "20270612T100000Z"]) });
    const r1 = await syncFeed(knex, feedId, { fetchText: first, now: NOW });
    assert.ok(r1 && r1.ok);
    // Published row first (the boat-version guard keeps closed time there); titles with guest names are not stored.
    const publishedId = (await knex.raw(`select id from public.boats where document_id='boat30' and published_at is not null order by id limit 1`)).rows[0].id;
    assert.deepEqual(await calendarRows(knex), [`${publishedId}|a|2027-06-10T08:00|2027-06-10T12:00`, `${publishedId}|b|2027-06-12T08:00|2027-06-12T10:00`]);
    assert.equal((await knex.raw(`select count(*)::int n from public.boat_blackouts where reason ilike '%petrov%'`)).rows[0].n, 0);

    const second = fakeFetch({ [FEED]: cal(["b", "20270612T090000Z", "20270612T110000Z"]) });
    await syncFeed(knex, feedId, { fetchText: second, now: new Date(NOW.getTime() + 15 * 60_000) });
    assert.deepEqual(await calendarRows(knex), [`${publishedId}|b|2027-06-12T09:00|2027-06-12T11:00`]);

    const down = fakeFetch({ [FEED]: { code: "feed_timeout" } });
    const r3 = await syncFeed(knex, feedId, { fetchText: down, now: new Date(NOW.getTime() + 30 * 60_000) });
    assert.deepEqual(r3, { ok: false, feedId, code: "feed_timeout" });
    assert.equal((await calendarRows(knex)).length, 1, "a failed read keeps the previous closed time");
    const [feed] = await listBoatFeeds(knex, "boat30");
    assert.equal(feed.last_status, "error");
    assert.equal(feed.last_error_code, "feed_timeout");
    assert.equal(feed.events_count, 1);
    assert.equal(feed.last_synced_at, "2027-06-01T08:15:00Z");
    assert.equal(JSON.stringify(feed).includes("/ical/boat.ics"), false, "the secret path is not shown");

    const html = fakeFetch({ [FEED]: "<html>sign in</html>" });
    assert.deepEqual(await syncFeed(knex, feedId, { fetchText: html, now: NOW }), { ok: false, feedId, code: "not_a_calendar" });

    // Hand removal is refused; the owner's own closure next to it says what blocks it.
    const row = (await knex.raw(`select id from public.boat_blackouts where closed_by='calendar'`)).rows[0];
    const boatIds = (await knex.raw(`select id from public.boats where document_id='boat30' order by (published_at is null), id`)).rows.map((x: any) => x.id);
    const logical = { requestedBoatId: boatIds[0], documentId: "boat30", boatIds };
    assert.deepEqual(await deleteBlackoutAs(knex, logical, row.id, "owner"), { ok: false, code: "blackout_from_calendar" });
    assert.deepEqual(await deleteBlackoutAs(knex, logical, row.id, "admin"), { ok: false, code: "blackout_from_calendar" });
    const overlap = await knex.transaction((trx: any) =>
      createOwnerBlackout(trx, logical, { start: new Date("2027-06-12T10:00:00Z"), end: new Date("2027-06-12T12:00:00Z") }, "phone", "owner")
    );
    assert.equal((overlap as any).code, "blackout_overlap");
    assert.equal((overlap as any).conflict.closed_by, "calendar");

    // Rules of the table: calendar rows need a link, other rows must not have one.
    await assert.rejects(knex.raw(`insert into public.boat_blackouts (boat_id, start_utc, end_utc, closed_by) values (?, '2027-07-01', '2027-07-02', 'calendar')`, [publishedId]));
    await assert.rejects(knex.raw(`insert into public.boat_blackouts (boat_id, start_utc, end_utc, closed_by, source_feed_id) values (?, '2027-07-01', '2027-07-02', 'owner', ?)`, [publishedId, feedId]));

    assert.equal(await removeBoatFeed(knex, "other", feedId), false);
    assert.equal(await removeBoatFeed(knex, "boat30", feedId), true);
    assert.deepEqual(await calendarRows(knex), []);
  });
});

test("outside busy time on a live Sharmar booking is recorded once, kept as a conflict, and resolved when it goes", { skip }, async () => {
  await withDb(async (knex) => {
    const boatId = (await knex.raw(`select id from public.boats where published_at is not null order by id limit 1`)).rows[0].id;
    await knex.raw(`insert into public.booking_requests (public_token) values ('tok-confirmed'), ('tok-expired')`);
    await knex.raw(
      `insert into public.bookings (boat_id, booking_request_id, status, slot_start_utc, slot_end_utc, expires_at) values
        (?, 1, 'confirmed', '2027-06-10T09:00Z', '2027-06-10T11:00Z', null),
        (?, 2, 'hold', '2027-06-12T09:00Z', '2027-06-12T11:00Z', '2027-05-31T00:00Z')`,
      [boatId, boatId]
    );
    const feedId = ((await addBoatFeed(knex, { documentId: "boat30", url: FEED, createdBy: "admin" })) as any).feed.id;
    const both = fakeFetch({ [FEED]: cal(["x", "20270610T100000Z", "20270610T130000Z"], ["y", "20270612T090000Z", "20270612T100000Z"]) });

    const r1: any = await syncFeed(knex, feedId, { fetchText: both, now: NOW });
    assert.deepEqual(r1.newConflicts, [{ bookingId: 1, reference_token: "tok-confirmed", start_utc: "2027-06-10T10:00:00Z", end_utc: "2027-06-10T13:00:00Z" }]);
    assert.equal((await knex.raw(`select status from public.bookings where id = 1`)).rows[0].status, "confirmed", "the Sharmar booking stays");
    assert.deepEqual(
      (await knex.raw(`select booking_request_id, kind from public.booking_trip_messages order by kind`)).rows,
      [{ booking_request_id: 1, kind: "admin_calendar_conflict" }, { booking_request_id: 1, kind: "owner_calendar_conflict" }]
    );

    const r2: any = await syncFeed(knex, feedId, { fetchText: both, now: new Date(NOW.getTime() + 15 * 60_000) });
    assert.deepEqual(r2.newConflicts, [], "the same conflict is reported once");
    assert.equal((await listBoatFeeds(knex, "boat30"))[0].open_conflicts, 1);

    const gone = fakeFetch({ [FEED]: cal(["y", "20270612T090000Z", "20270612T100000Z"]) });
    await syncFeed(knex, feedId, { fetchText: gone, now: new Date(NOW.getTime() + 30 * 60_000) });
    assert.equal((await listBoatFeeds(knex, "boat30"))[0].open_conflicts, 0);

    const back: any = await syncFeed(knex, feedId, { fetchText: both, now: new Date(NOW.getTime() + 45 * 60_000) });
    assert.equal(back.newConflicts.length, 1, "a conflict that comes back is reported again");
  });
});

test("the schedule reads only links that are due; before confirming, stale links are read again", { skip }, async () => {
  await withDb(async (knex) => {
    const a = ((await addBoatFeed(knex, { documentId: "boat30", url: FEED, createdBy: "owner" })) as any).feed.id;
    const otherUrl = "https://other.example.com/cal.ics";
    const b = ((await addBoatFeed(knex, { documentId: "boat30", url: otherUrl, createdBy: "owner" })) as any).feed.id;
    const fetchText = fakeFetch({ [FEED]: cal(["a", "20270610T080000Z", "20270610T090000Z"]), [otherUrl]: { code: "feed_forbidden" } });

    const c1 = await runCalendarSyncCycle(knex, { fetchText, now: NOW });
    assert.deepEqual({ synced: c1.synced, failed: c1.failed, events: c1.events }, { synced: 1, failed: 1, events: 1 });
    const c2 = await runCalendarSyncCycle(knex, { fetchText, now: new Date(NOW.getTime() + 5 * 60_000) });
    assert.equal(c2.synced + c2.failed, 0, "nothing is due 5 minutes later");
    const c3 = await runCalendarSyncCycle(knex, { fetchText, now: new Date(NOW.getTime() + 15 * 60_000) });
    assert.equal(c3.synced + c3.failed, 2);

    fetchText.calls.length = 0;
    const fresh = await refreshBoatFeedsIfStale(knex, "boat30", { fetchText, now: new Date(NOW.getTime() + 18 * 60_000) });
    // a was read at +15 (fresh); b never succeeded, so it is read again and fails without stopping anything.
    assert.deepEqual(fetchText.calls, [otherUrl]);
    assert.deepEqual({ refreshed: fresh.refreshed, failed: fresh.failed }, { refreshed: 0, failed: 1 });

    for (let i = 0; i < 3; i++) await addBoatFeed(knex, { documentId: "boat30", url: `https://x${i}.example.com/c.ics`, createdBy: "owner" });
    assert.deepEqual(await addBoatFeed(knex, { documentId: "boat30", url: "https://x9.example.com/c.ics", createdBy: "owner" }), { ok: false, code: "feed_limit_reached" });
    assert.ok(a && b);
  });
});

test("the boat's own link shows trips with turnaround, live requests as tentative and closed time; nothing personal", { skip }, async () => {
  await withDb(async (knex) => {
    const boatId = (await knex.raw(`select id from public.boats where published_at is not null order by id limit 1`)).rows[0].id;
    await knex.raw(`insert into public.booking_requests (public_token) values ('aaaaaaaaaaaaaaaa'), ('bbbbbbbbbbbbbbbb'), ('cccccccccccccccc')`);
    await knex.raw(
      `insert into public.bookings (boat_id, booking_request_id, status, slot_start_utc, slot_end_utc, expires_at, turnaround_minutes) values
        (?, 1, 'confirmed', '2027-06-10T09:00Z', '2027-06-10T11:00Z', null, 60),
        (?, 2, 'hold', '2027-06-11T09:00Z', '2027-06-11T11:00Z', '2027-06-02T00:00Z', 60),
        (?, 3, 'hold', '2027-06-12T09:00Z', '2027-06-12T11:00Z', '2027-05-31T00:00Z', 60),
        (?, null, 'cancelled', '2027-06-13T09:00Z', '2027-06-13T11:00Z', null, 0)`,
      [boatId, boatId, boatId, boatId]
    );
    const boatIds = (await knex.raw(`select id from public.boats order by (published_at is null), id`)).rows.map((x: any) => x.id);
    const logical = { requestedBoatId: boatIds[0], documentId: "boat30", boatIds };
    await knex.transaction((trx: any) =>
      createOwnerBlackout(trx, logical, { start: new Date("2027-06-14T00:00:00Z"), end: new Date("2027-06-15T00:00:00Z") }, "Ivan +382 phone", "owner")
    );
    const feedId = ((await addBoatFeed(knex, { documentId: "boat30", url: FEED, createdBy: "owner" })) as any).feed.id;
    await syncFeed(knex, feedId, { fetchText: fakeFetch({ [FEED]: cal(["ext", "20270616T080000Z", "20270616T120000Z"]) }), now: NOW });

    const token = await exportTokenFor(knex, "boat30", "owner");
    assert.equal(await exportTokenFor(knex, "boat30", "admin"), token, "the same link every time");
    const ics = (await exportCalendar(knex, token, NOW))!;
    assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
    const events = ics.split("BEGIN:VEVENT").slice(1).map((block) => ({
      start: /DTSTART:(\S+)/.exec(block)![1],
      end: /DTEND:(\S+)/.exec(block)![1],
      status: /STATUS:(\S+)/.exec(block)![1],
    }));
    assert.deepEqual(events, [
      { start: "20270610T080000Z", end: "20270610T120000Z", status: "CONFIRMED" },
      { start: "20270611T080000Z", end: "20270611T120000Z", status: "TENTATIVE" },
      { start: "20270614T000000Z", end: "20270615T000000Z", status: "CONFIRMED" },
    ]);
    assert.equal(/Ivan|phone|\+382/.test(ics), false, "the owner's note is not in the feed");
    assert.equal(/2027061[36]/.test(ics), false, "cancelled trips and synced calendar time are not sent back");

    // Read back through another platform: Sharmar's own events are recognised and skipped (no echo).
    const back = parseIcs(ics, { now: NOW, zone: "Europe/Podgorica" });
    assert.equal(back.events.length, 0);
    assert.equal(back.skipped.own, 3);

    assert.equal(await exportCalendar(knex, "x".repeat(43), NOW), null);
    assert.equal(await exportCalendar(knex, "short", NOW), null);
    const rotated = await rotateExportToken(knex, "boat30", "owner");
    assert.notEqual(rotated, token);
    assert.equal(await exportCalendar(knex, token, NOW), null, "the old link stops working");
    assert.ok(await exportCalendar(knex, rotated, NOW));
  });
});

test("before approval: busy time from a calendar over the slot is found; unreadable links only warn", { skip }, async () => {
  await withDb(async (knex) => {
    const boatId = (await knex.raw(`select id from public.boats where published_at is not null order by id limit 1`)).rows[0].id;
    await knex.raw(`insert into public.booking_requests (public_token) values ('tok-1')`);
    await knex.raw(`insert into public.bookings (boat_id, booking_request_id, status, slot_start_utc, slot_end_utc, expires_at) values (?, 1, 'hold', '2027-06-10T09:00Z', '2027-06-10T11:00Z', '2027-06-02T00:00Z')`, [boatId]);
    assert.equal(await boatDocumentForRequest(knex, { publicToken: "tok-1" }), "boat30");
    assert.equal(await boatDocumentForRequest(knex, { bookingRequestId: 1 }), "boat30");
    assert.equal(await boatDocumentForRequest(knex, { publicToken: "nope" }), null);

    const feedId = ((await addBoatFeed(knex, { documentId: "boat30", url: FEED, createdBy: "owner" })) as any).feed.id;
    const slot = [new Date("2027-06-10T09:00:00Z"), new Date("2027-06-10T11:00:00Z")] as const;
    assert.equal(await calendarBusyOver(knex, boatId, ...slot), false);

    const off = await refreshBeforeDecision(knex, "boat30", { now: NOW, env: {}, fetchText: fakeFetch({}) });
    assert.deepEqual(off, { warning: null }, "switched off: nothing is read");
    const busy = fakeFetch({ [FEED]: cal(["e", "20270610T100000Z", "20270610T120000Z"]) });
    const on = await refreshBeforeDecision(knex, "boat30", { now: NOW, env: { CALENDAR_SYNC_ENABLED: "true" }, fetchText: busy });
    assert.deepEqual(on, { warning: null });
    assert.equal(await calendarBusyOver(knex, boatId, ...slot), true);

    const down = fakeFetch({ [FEED]: { code: "feed_timeout" } });
    const later = new Date(NOW.getTime() + 10 * 60_000);
    assert.deepEqual(await refreshBeforeDecision(knex, "boat30", { now: later, env: { CALENDAR_SYNC_ENABLED: "true" }, fetchText: down }), {
      warning: "calendar_not_refreshed",
    });
    assert.equal(await calendarBusyOver(knex, boatId, ...slot), true, "the last known busy time stays");
    assert.ok(feedId);
  });
});
