// iCalendar (RFC 5545) reader for calendar sync (26.12.2026): busy time from Google/Apple calendars and other
// boat platforms becomes closed time in Sharmar. Only start/end/UID/status are read; titles and descriptions
// (guest names on other platforms) are never kept.
//
// Supported: folded lines; DTSTART/DTEND/DURATION in UTC, with TZID (IANA, a few Windows names, prefixed ids) or
// floating/all-day in the boat's time zone; STATUS:CANCELLED and TRANSP:TRANSPARENT are not busy; weekly
// RRULE (INTERVAL, COUNT, UNTIL, BYDAY, WKST) with EXDATE and RECURRENCE-ID overrides. Any other repeat rule
// keeps only its first occurrence and adds a warning (decision of 26.12.2026).

export type BusyEvent = { uid: string; start: Date; end: Date };

export type ParseWarning =
  | "recurrence_unsupported"
  | "rdate_ignored"
  | "unknown_timezone"
  | "too_many_events"
  | "not_a_calendar";

export type ParseResult = {
  events: BusyEvent[];
  skipped: { cancelled: number; free: number; invalid: number; past: number; beyond_horizon: number; own: number };
  warnings: ParseWarning[];
};

export type ParseOptions = {
  now: Date;
  /** IANA zone for all-day and floating times: the boat's zone. */
  zone: string;
  horizonDays?: number;
  maxEvents?: number;
};

const DAY_MS = 86_400_000;
const MAX_OCCURRENCE_STEPS = 20_000;

type Prop = { name: string; params: Record<string, string>; value: string };

const WINDOWS_ZONES: Record<string, string> = {
  "central europe standard time": "Europe/Belgrade",
  "central european standard time": "Europe/Warsaw",
  "w. europe standard time": "Europe/Berlin",
  "romance standard time": "Europe/Paris",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "e. europe standard time": "Europe/Chisinau",
  "fle standard time": "Europe/Kiev",
  "gtb standard time": "Europe/Bucharest",
  "russian standard time": "Europe/Moscow",
  "turkey standard time": "Europe/Istanbul",
  "utc": "UTC",
  "coordinated universal time": "UTC",
};

export function isValidZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** IANA zone for a TZID, or null when it cannot be recognised. */
export function resolveZone(tzid: string): string | null {
  const raw = tzid.trim().replace(/^"|"$/g, "");
  if (!raw) return null;
  if (isValidZone(raw)) return raw;
  const windows = WINDOWS_ZONES[raw.toLowerCase()];
  if (windows) return windows;
  // "/mozilla.org/20050126_1/Europe/Rome", "/freeassociation.sourceforge.net/Europe/Belgrade"
  const match = /([A-Za-z]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/.exec(raw);
  if (match && isValidZone(match[1])) return match[1];
  return null;
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneOffsetMs(utcMs: number, zone: string): number {
  let fmt = offsetFormatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    offsetFormatters.set(zone, fmt);
  }
  const parts: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Wall-clock time in a zone -> UTC ms. A time inside a spring-forward gap moves forward by the gap. */
export function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = guess - zoneOffsetMs(guess, zone);
  const second = guess - zoneOffsetMs(first, zone);
  return second;
}

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };

function utcToWall(utcMs: number, zone: string): Wall {
  const local = new Date(utcMs + zoneOffsetMs(utcMs, zone));
  return {
    y: local.getUTCFullYear(),
    mo: local.getUTCMonth() + 1,
    d: local.getUTCDate(),
    h: local.getUTCHours(),
    mi: local.getUTCMinutes(),
    s: local.getUTCSeconds(),
  };
}

type DateValue =
  | { kind: "date"; y: number; mo: number; d: number }
  | { kind: "utc"; ms: number }
  | { kind: "local"; wall: Wall; zone: string };

function parseDateValue(prop: Prop, defaultZone: string, warn: (w: ParseWarning) => void): DateValue | null {
  return parseDateText(prop.value.trim(), prop.params, defaultZone, warn);
}

function parseDateText(
  text: string,
  params: Record<string, string>,
  defaultZone: string,
  warn: (w: ParseWarning) => void
): DateValue | null {
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (dateOnly) {
    const [y, mo, d] = dateOnly.slice(1).map(Number);
    if (!validYmd(y, mo, d)) return null;
    return { kind: "date", y, mo, d };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(text);
  if (!dt) return null;
  const [y, mo, d, h, mi, s] = dt.slice(1, 7).map(Number);
  if (!validYmd(y, mo, d) || h > 23 || mi > 59 || s > 60) return null;
  if (dt[7] === "Z") return { kind: "utc", ms: Date.UTC(y, mo - 1, d, h, mi, Math.min(s, 59)) };
  let zone = defaultZone;
  if (params.TZID) {
    const resolved = resolveZone(params.TZID);
    if (resolved) zone = resolved;
    else warn("unknown_timezone");
  }
  return { kind: "local", wall: { y, mo, d, h, mi, s: Math.min(s, 59) }, zone };
}

function validYmd(y: number, mo: number, d: number): boolean {
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

function toUtcMs(value: DateValue, zone: string): number {
  if (value.kind === "utc") return value.ms;
  if (value.kind === "date") return wallToUtc(value.y, value.mo, value.d, 0, 0, 0, zone);
  const w = value.wall;
  return wallToUtc(w.y, w.mo, w.d, w.h, w.mi, w.s, value.zone);
}

/** ISO 8601 duration as RFC 5545 writes it: P1W, P2D, PT3H30M, P1DT12H. Returns [days, ms] or null. */
export function parseDuration(text: string): { days: number; ms: number } | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text.trim());
  if (!m || m[1] === "-" || text.trim() === "P" || /T$/.test(text.trim())) return null;
  const weeks = Number(m[2] || 0);
  const days = Number(m[3] || 0) + weeks * 7;
  const ms = (Number(m[4] || 0) * 3600 + Number(m[5] || 0) * 60 + Number(m[6] || 0)) * 1000;
  if (days === 0 && ms === 0) return null;
  return { days, ms };
}

function unfold(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
}

function parseLine(line: string): Prop | null {
  // name *(";" param) ":" value — a colon inside a quoted parameter value does not end the name part.
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const pieces: string[] = [];
  let cur = "";
  inQuote = false;
  for (const c of head) {
    if (c === '"') inQuote = !inQuote;
    if (c === ";" && !inQuote) {
      pieces.push(cur);
      cur = "";
    } else cur += c;
  }
  pieces.push(cur);
  const name = pieces.shift()!.trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const piece of pieces) {
    const eq = piece.indexOf("=");
    if (eq > 0) params[piece.slice(0, eq).trim().toUpperCase()] = piece.slice(eq + 1).trim().replace(/^"|"$/g, "");
  }
  return { name, params, value };
}

type RawEvent = { props: Prop[] };

function first(ev: RawEvent, name: string): Prop | undefined {
  return ev.props.find((p) => p.name === name);
}

function all(ev: RawEvent, name: string): Prop[] {
  return ev.props.filter((p) => p.name === name);
}

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

type Rule = { interval: number; count: number | null; until: DateValue | null; byday: number[]; wkst: number };

function parseWeeklyRule(text: string, defaultZone: string, warn: (w: ParseWarning) => void): Rule | null {
  const parts: Record<string, string> = {};
  for (const piece of text.split(";")) {
    const eq = piece.indexOf("=");
    if (eq > 0) parts[piece.slice(0, eq).trim().toUpperCase()] = piece.slice(eq + 1).trim().toUpperCase();
  }
  if (parts.FREQ !== "WEEKLY") return null;
  const allowed = new Set(["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST"]);
  if (Object.keys(parts).some((key) => !allowed.has(key))) return null;
  if (parts.COUNT && parts.UNTIL) return null;
  const interval = parts.INTERVAL ? Number(parts.INTERVAL) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 52) return null;
  const count = parts.COUNT ? Number(parts.COUNT) : null;
  if (count !== null && (!Number.isInteger(count) || count < 1)) return null;
  let until: DateValue | null = null;
  if (parts.UNTIL) {
    until = parseDateText(parts.UNTIL, {}, defaultZone, warn);
    if (!until) return null;
  }
  const byday: number[] = [];
  if (parts.BYDAY) {
    for (const day of parts.BYDAY.split(",")) {
      const idx = WEEKDAYS.indexOf(day.trim());
      if (idx < 0) return null; // "1MO" and similar belong to monthly rules
      if (!byday.includes(idx)) byday.push(idx);
    }
  }
  const wkst = parts.WKST ? WEEKDAYS.indexOf(parts.WKST) : 1;
  if (wkst < 0) return null;
  return { interval, count, until, byday, wkst };
}

/** Day number (days since 1970-01-01) of a calendar date; weekday of day number n is (n + 4) % 7 (0 = Sunday). */
function dayNumber(y: number, mo: number, d: number): number {
  return Math.round(Date.UTC(y, mo - 1, d) / DAY_MS);
}

function fromDayNumber(n: number): { y: number; mo: number; d: number } {
  const date = new Date(n * DAY_MS);
  return { y: date.getUTCFullYear(), mo: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function weekday(n: number): number {
  return (((n + 4) % 7) + 7) % 7;
}

export function parseIcs(text: string, options: ParseOptions): ParseResult {
  const now = options.now.getTime();
  const horizonEnd = now + (options.horizonDays ?? 400) * DAY_MS;
  const maxEvents = options.maxEvents ?? 2000;
  const zone = isValidZone(options.zone) ? options.zone : "Europe/Podgorica";
  const warnings = new Set<ParseWarning>();
  const warn = (w: ParseWarning) => warnings.add(w);
  const skipped = { cancelled: 0, free: 0, invalid: 0, past: 0, beyond_horizon: 0, own: 0 };

  const lines = unfold(text);
  if (!lines.some((line) => line.trim().toUpperCase() === "BEGIN:VCALENDAR")) {
    return { events: [], skipped, warnings: ["not_a_calendar"] };
  }

  const raw: RawEvent[] = [];
  let current: RawEvent | null = null;
  let depth = 0; // nested components inside VEVENT (VALARM) are ignored
  for (const line of lines) {
    if (!line.trim()) continue;
    const upper = line.trim().toUpperCase();
    if (upper === "BEGIN:VEVENT" && !current) {
      current = { props: [] };
      depth = 0;
      continue;
    }
    if (!current) continue;
    if (upper.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (upper.startsWith("END:")) {
      if (depth > 0) depth--;
      else if (upper === "END:VEVENT") {
        raw.push(current);
        current = null;
      }
      continue;
    }
    if (depth > 0) continue;
    const prop = parseLine(line);
    if (prop) current.props.push(prop);
  }

  type Span = { start: number; end: number; uid: string };
  const spans: Span[] = [];
  const overrides = new Map<string, Set<number>>();

  // Overrides of single occurrences (RECURRENCE-ID): the original occurrence is replaced (or cancelled).
  for (const ev of raw) {
    const rid = first(ev, "RECURRENCE-ID");
    const uid = first(ev, "UID")?.value.trim();
    if (!rid || !uid) continue;
    const value = parseDateValue(rid, zone, warn);
    if (!value) continue;
    if (!overrides.has(uid)) overrides.set(uid, new Set());
    overrides.get(uid)!.add(toUtcMs(value, zone));
  }

  for (const ev of raw) {
    // Sharmar's own busy time coming back through another platform's calendar (UIDs end in @sharmar.me).
    if (/@sharmar\.me$/i.test(first(ev, "UID")?.value.trim() || "")) {
      skipped.own++;
      continue;
    }
    const status = first(ev, "STATUS")?.value.trim().toUpperCase();
    if (status === "CANCELLED") {
      skipped.cancelled++;
      continue;
    }
    if (first(ev, "TRANSP")?.value.trim().toUpperCase() === "TRANSPARENT") {
      skipped.free++;
      continue;
    }
    const startProp = first(ev, "DTSTART");
    const start = startProp ? parseDateValue(startProp, zone, warn) : null;
    if (!start) {
      skipped.invalid++;
      continue;
    }
    const endProp = first(ev, "DTEND");
    const durationProp = first(ev, "DURATION");
    let endValue: DateValue | null = null;
    let duration: { days: number; ms: number } | null = null;
    if (endProp) {
      endValue = parseDateValue(endProp, zone, warn);
      if (!endValue) {
        skipped.invalid++;
        continue;
      }
    } else if (durationProp) {
      duration = parseDuration(durationProp.value);
      if (!duration) {
        skipped.invalid++;
        continue;
      }
    } else if (start.kind === "date") {
      duration = { days: 1, ms: 0 };
    } else {
      // A timed event without an end takes no time (RFC 5545 3.6.1): nothing is busy.
      skipped.invalid++;
      continue;
    }

    const eventZone = start.kind === "local" ? start.zone : start.kind === "utc" ? "UTC" : zone;
    const startMs = toUtcMs(start, zone);
    let endFor: (occStart: number, occWall: Wall | null) => number;
    if (start.kind === "date" && (endValue?.kind === "date" || duration)) {
      const days = endValue && endValue.kind === "date"
        ? dayNumber(endValue.y, endValue.mo, endValue.d) - dayNumber(start.y, start.mo, start.d)
        : duration!.days + Math.ceil(duration!.ms / DAY_MS);
      endFor = (_occStart, wall) => {
        const n = dayNumber(wall!.y, wall!.mo, wall!.d) + days;
        const date = fromDayNumber(n);
        return wallToUtc(date.y, date.mo, date.d, 0, 0, 0, zone);
      };
    } else if (endValue) {
      const length = toUtcMs(endValue, zone) - startMs;
      endFor = (occStart) => occStart + length;
    } else {
      const { days, ms } = duration!;
      endFor = (occStart, wall) => {
        if (!days || !wall) return occStart + ms + days * DAY_MS;
        // Days in a duration keep the wall-clock time across a daylight-saving change.
        const date = fromDayNumber(dayNumber(wall.y, wall.mo, wall.d) + days);
        return wallToUtc(date.y, date.mo, date.d, wall.h, wall.mi, wall.s, eventZone) + ms;
      };
    }

    const uid = first(ev, "UID")?.value.trim() || `nouid-${startMs}`;
    const isOverride = Boolean(first(ev, "RECURRENCE-ID"));
    const ruleProp = first(ev, "RRULE");
    if (all(ev, "RDATE").length) warn("rdate_ignored");

    const startWall: Wall =
      start.kind === "date"
        ? { y: start.y, mo: start.mo, d: start.d, h: 0, mi: 0, s: 0 }
        : start.kind === "local"
          ? start.wall
          : utcToWall(startMs, "UTC");

    if (!ruleProp || isOverride) {
      spans.push({ uid, start: startMs, end: endFor(startMs, startWall) });
      continue;
    }

    const rule = parseWeeklyRule(ruleProp.value, zone, warn);
    if (!rule) {
      warn("recurrence_unsupported");
      spans.push({ uid, start: startMs, end: endFor(startMs, startWall) });
      continue;
    }

    const excluded = new Set<number>(overrides.get(uid) ?? []);
    for (const ex of all(ev, "EXDATE")) {
      for (const piece of ex.value.split(",")) {
        const value = parseDateText(piece.trim(), ex.params, zone, warn);
        if (!value) continue;
        if (value.kind === "date" && start.kind !== "date") {
          // A date-only EXDATE on a timed series removes that day's occurrence.
          excluded.add(wallToUtc(value.y, value.mo, value.d, startWall.h, startWall.mi, startWall.s, eventZone));
        } else excluded.add(toUtcMs(value, zone));
      }
    }

    const untilMs = rule.until
      ? rule.until.kind === "date"
        ? wallToUtc(rule.until.y, rule.until.mo, rule.until.d, 23, 59, 59, eventZone)
        : toUtcMs(rule.until, zone)
      : null;
    const days = rule.byday.length ? [...rule.byday] : [weekday(dayNumber(startWall.y, startWall.mo, startWall.d))];
    // Order the week from WKST, as RFC 5545 counts weeks.
    days.sort((a, b) => ((a - rule.wkst + 7) % 7) - ((b - rule.wkst + 7) % 7));
    const startDay = dayNumber(startWall.y, startWall.mo, startWall.d);
    const weekStart = startDay - ((weekday(startDay) - rule.wkst + 7) % 7);

    let produced = 0;
    let steps = 0;
    let week = 0;
    // Without COUNT the series can be joined in the current week; COUNT needs counting from the first one.
    if (rule.count === null) {
      const nowDay = Math.floor((now - 7 * DAY_MS) / DAY_MS);
      if (nowDay > weekStart) {
        const weeksAhead = Math.floor((nowDay - weekStart) / 7);
        week = weeksAhead - (weeksAhead % rule.interval);
      }
    }
    outer: for (; steps < MAX_OCCURRENCE_STEPS; week += rule.interval) {
      for (const day of days) {
        steps++;
        const n = weekStart + week * 7 + ((day - rule.wkst + 7) % 7);
        if (n < startDay) continue;
        const date = fromDayNumber(n);
        const occWall: Wall = { y: date.y, mo: date.mo, d: date.d, h: startWall.h, mi: startWall.mi, s: startWall.s };
        const occStart =
          start.kind === "date"
            ? wallToUtc(date.y, date.mo, date.d, 0, 0, 0, zone)
            : wallToUtc(date.y, date.mo, date.d, startWall.h, startWall.mi, startWall.s, eventZone);
        if (untilMs !== null && occStart > untilMs) break outer;
        if (rule.count !== null && produced >= rule.count) break outer;
        produced++;
        if (occStart >= horizonEnd) break outer;
        if (excluded.has(occStart)) continue;
        spans.push({ uid: `${uid}#${new Date(occStart).toISOString()}`, start: occStart, end: endFor(occStart, occWall) });
      }
    }
  }

  const events: BusyEvent[] = [];
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    if (!(span.end > span.start)) {
      skipped.invalid++;
      continue;
    }
    if (span.end <= now) {
      skipped.past++;
      continue;
    }
    if (span.start >= horizonEnd) {
      skipped.beyond_horizon++;
      continue;
    }
    if (events.length >= maxEvents) {
      warn("too_many_events");
      break;
    }
    events.push({
      uid: span.uid.slice(0, 500),
      start: new Date(Math.max(span.start, now)),
      end: new Date(Math.min(span.end, horizonEnd)),
    });
  }
  return { events, skipped, warnings: [...warnings] };
}
