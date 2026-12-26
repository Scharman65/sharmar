// Calendar sync reader (26.12.2026): what becomes busy time from an iCalendar feed.
import assert from "node:assert/strict";
import test from "node:test";

import { parseDuration, parseIcs, resolveZone, wallToUtc } from "../../src/api/booking/services/ical-parse";

const NOW = new Date("2027-06-01T00:00:00Z");
const ZONE = "Europe/Podgorica";

function cal(...events: string[]) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", ...events, "END:VCALENDAR"].join("\r\n");
}

function ev(...lines: string[]) {
  return ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
}

function iso(events: { start: Date; end: Date }[]) {
  return events.map((e) => `${e.start.toISOString()}/${e.end.toISOString()}`);
}

test("UTC, zoned and floating times; all-day events use the boat's zone", () => {
  const r = parseIcs(
    cal(
      ev("UID:a", "DTSTART:20270610T080000Z", "DTEND:20270610T120000Z"),
      ev("UID:b", "DTSTART;TZID=Europe/Berlin:20270611T100000", "DTEND;TZID=Europe/Berlin:20270611T140000"),
      ev("UID:c", "DTSTART:20270612T090000", "DTEND:20270612T110000"),
      ev("UID:d", "DTSTART;VALUE=DATE:20270615", "DTEND;VALUE=DATE:20270617")
    ),
    { now: NOW, zone: ZONE }
  );
  assert.deepEqual(iso(r.events), [
    "2027-06-10T08:00:00.000Z/2027-06-10T12:00:00.000Z",
    "2027-06-11T08:00:00.000Z/2027-06-11T12:00:00.000Z",
    "2027-06-12T07:00:00.000Z/2027-06-12T09:00:00.000Z",
    "2027-06-14T22:00:00.000Z/2027-06-16T22:00:00.000Z",
  ]);
  assert.deepEqual(r.warnings, []);
});

test("folded lines, DURATION, a missing all-day end, Windows and prefixed zone names", () => {
  const r = parseIcs(
    cal(
      ev("UID:long-uid-", " continued", "DTSTART:20270620T100000Z", "DURATION:PT2H30M"),
      ev("UID:allday", "DTSTART;VALUE=DATE:20270701"),
      ev("UID:win", 'DTSTART;TZID="Central Europe Standard Time":20270702T100000', "DURATION:PT1H"),
      ev("UID:moz", "DTSTART;TZID=/mozilla.org/20050126_1/Europe/Rome:20270703T100000", "DURATION:PT1H")
    ),
    { now: NOW, zone: ZONE }
  );
  assert.equal(r.events[0].uid, "long-uid-continued");
  assert.deepEqual(iso(r.events), [
    "2027-06-20T10:00:00.000Z/2027-06-20T12:30:00.000Z",
    "2027-06-30T22:00:00.000Z/2027-07-01T22:00:00.000Z",
    "2027-07-02T08:00:00.000Z/2027-07-02T09:00:00.000Z",
    "2027-07-03T08:00:00.000Z/2027-07-03T09:00:00.000Z",
  ]);
});

test("cancelled, free, past, broken and timed events without an end are not busy; ongoing ones start now", () => {
  const r = parseIcs(
    cal(
      ev("UID:x1", "STATUS:CANCELLED", "DTSTART:20270610T080000Z", "DTEND:20270610T090000Z"),
      ev("UID:x2", "TRANSP:TRANSPARENT", "DTSTART:20270610T080000Z", "DTEND:20270610T090000Z"),
      ev("UID:x3", "DTSTART:20270510T080000Z", "DTEND:20270510T090000Z"),
      ev("UID:x4", "DTSTART:2027-06-10", "DTEND:20270610T090000Z"),
      ev("UID:x5", "DTSTART:20270610T080000Z"),
      ev("UID:x6", "DTSTART:20270531T200000Z", "DTEND:20270601T040000Z"),
      ev("UID:sharmar-booking-7@sharmar.me", "DTSTART:20270613T080000Z", "DTEND:20270613T090000Z"),
      "BEGIN:VEVENT\r\nUID:x7\r\nDTSTART:20270611T080000Z\r\nDTEND:20270611T090000Z\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT"
    ),
    { now: NOW, zone: ZONE }
  );
  assert.deepEqual(r.skipped, { cancelled: 1, free: 1, invalid: 2, past: 1, beyond_horizon: 0, own: 1 });
  assert.deepEqual(iso(r.events), [
    "2027-06-01T00:00:00.000Z/2027-06-01T04:00:00.000Z",
    "2027-06-11T08:00:00.000Z/2027-06-11T09:00:00.000Z",
  ]);
});

test("weekly series keep the local time across the autumn clock change, with EXDATE and a moved occurrence", () => {
  const now = new Date("2027-10-01T00:00:00Z");
  const r = parseIcs(
    cal(
      ev(
        "UID:sat",
        "DTSTART;TZID=Europe/Podgorica:20271016T100000",
        "DTEND;TZID=Europe/Podgorica:20271016T140000",
        "RRULE:FREQ=WEEKLY;BYDAY=SA;COUNT=4",
        "EXDATE;TZID=Europe/Podgorica:20271023T100000"
      ),
      ev("UID:sat", "RECURRENCE-ID;TZID=Europe/Podgorica:20271106T100000", "DTSTART;TZID=Europe/Podgorica:20271106T120000", "DTEND;TZID=Europe/Podgorica:20271106T150000")
    ),
    { now, zone: ZONE }
  );
  // 16.10 (CEST), 23.10 excluded, 30.10 (CEST), 06.11 moved to 12:00 (CET)
  assert.deepEqual(iso(r.events), [
    "2027-10-16T08:00:00.000Z/2027-10-16T12:00:00.000Z",
    "2027-10-30T08:00:00.000Z/2027-10-30T12:00:00.000Z",
    "2027-11-06T11:00:00.000Z/2027-11-06T14:00:00.000Z",
  ]);
  assert.deepEqual(r.warnings, []);
});

test("an old weekly series without an end shows only occurrences from now to the horizon", () => {
  const r = parseIcs(
    cal(ev("UID:w", "DTSTART;VALUE=DATE:20200104", "DTEND;VALUE=DATE:20200105", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU")),
    { now: NOW, zone: ZONE, horizonDays: 30 }
  );
  // 30 days from Tue 01.06.2027 hold four weekends; every other one is in the series: 12-13.06 and 26-27.06.
  assert.deepEqual(
    r.events.map((e) => e.start.toISOString()),
    ["2027-06-11T22:00:00.000Z", "2027-06-12T22:00:00.000Z", "2027-06-25T22:00:00.000Z", "2027-06-26T22:00:00.000Z"]
  );
  for (const e of r.events) {
    const local = new Date(e.start.getTime() + 2 * 3600_000);
    assert.ok([0, 6].includes(local.getUTCDay()), "only Saturdays and Sundays");
    assert.ok(e.start >= NOW);
  }
  // Every other weekend: the first Saturday is 2020-01-04, so weekends in the series are an even number of weeks away.
  const firstSat = Date.UTC(2020, 0, 4);
  for (const e of r.events) {
    const day = Math.floor((e.start.getTime() + 2 * 3600_000 - firstSat) / 86_400_000);
    assert.equal(Math.floor(day / 7) % 2, 0);
  }
});

test("UNTIL ends a weekly series; other repeat rules keep the first occurrence with a warning", () => {
  const r = parseIcs(
    cal(
      ev("UID:u", "DTSTART:20270607T080000Z", "DTEND:20270607T090000Z", "RRULE:FREQ=WEEKLY;UNTIL=20270621T080000Z"),
      ev("UID:d", "DTSTART:20270608T080000Z", "DTEND:20270608T090000Z", "RRULE:FREQ=DAILY;COUNT=5"),
      ev("UID:m", "DTSTART:20270609T080000Z", "DTEND:20270609T090000Z", "RRULE:FREQ=WEEKLY;BYMONTH=6")
    ),
    { now: NOW, zone: ZONE }
  );
  assert.deepEqual(
    r.events.map((e) => e.uid.split("#")[0] + "@" + e.start.toISOString().slice(0, 10)),
    ["u@2027-06-07", "d@2027-06-08", "m@2027-06-09", "u@2027-06-14", "u@2027-06-21"]
  );
  assert.deepEqual(r.warnings, ["recurrence_unsupported"]);
});

test("unknown zones fall back to the boat's zone with a warning; non-calendars and too many events are reported", () => {
  const r = parseIcs(cal(ev("UID:z", "DTSTART;TZID=Mars/Olympus:20270610T100000", "DURATION:PT1H")), { now: NOW, zone: ZONE });
  assert.equal(r.events[0].start.toISOString(), "2027-06-10T08:00:00.000Z");
  assert.deepEqual(r.warnings, ["unknown_timezone"]);

  assert.deepEqual(parseIcs("<html>login</html>", { now: NOW, zone: ZONE }).warnings, ["not_a_calendar"]);

  const many = cal(...Array.from({ length: 5 }, (_, i) => ev(`UID:n${i}`, `DTSTART:2027061${i}T080000Z`, "DURATION:PT1H")));
  const limited = parseIcs(many, { now: NOW, zone: ZONE, maxEvents: 3 });
  assert.equal(limited.events.length, 3);
  assert.deepEqual(limited.warnings, ["too_many_events"]);
});

test("helpers: durations, zones, wall time in a spring-forward gap", () => {
  assert.deepEqual(parseDuration("P1W"), { days: 7, ms: 0 });
  assert.deepEqual(parseDuration("P1DT2H"), { days: 1, ms: 7_200_000 });
  assert.equal(parseDuration("-PT1H"), null);
  assert.equal(parseDuration("PT"), null);
  assert.equal(resolveZone("W. Europe Standard Time"), "Europe/Berlin");
  assert.equal(resolveZone("Nowhere/Land"), null);
  // 28.03.2027 02:30 does not exist in Podgorica: moves forward to 03:30 CEST = 01:30 UTC.
  assert.equal(new Date(wallToUtc(2027, 3, 28, 2, 30, 0, ZONE)).toISOString(), "2027-03-28T01:30:00.000Z");
});
