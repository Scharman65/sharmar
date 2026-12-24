// Admin "Reports" (stage D, 24.12.2026): periods in Montenegro time, plain labels, the Excel file.
import { bookingStatusLabel } from "@/lib/bookingStatusLabels";

export type ReportLang = "ru" | "en" | "me";
export const REPORT_TIME_ZONE = "Europe/Podgorica";
const LOCALE: Record<ReportLang, string> = { ru: "ru-RU", en: "en-GB", me: "sr-Latn-ME" };

export type ReportRow = {
  id: number;
  reference: string;
  status: string;
  bookingMode: string | null;
  createdAt: string | null;
  tripStart: string | null;
  tripEnd: string | null;
  guests: number | null;
  boatDocumentId: string | null;
  boatTitle: string | null;
  marina: string | null;
  route: string | null;
  ownerKey: string | null;
  ownerName: string | null;
  totalCents: number;
  feeCents: number;
  ownerCashCents: number;
  currency: string;
  feePaidCents: number;
  feePaidAt: string | null;
  paymentNeedsReview: boolean;
  refundStatus: string;
  refundCompletedAt: string | null;
  cancellationReason: string | null;
  ownerDecision: "approved" | "declined" | null;
  ownerDecidedAt: string | null;
  createdInPeriod: boolean;
  paidInPeriod: boolean;
  refundedInPeriod: boolean;
};

export type ReportOutcome =
  | "waiting_owner"
  | "waiting_payment"
  | "confirmed"
  | "completed"
  | "paid_conflict"
  | "declined"
  | "owner_no_answer"
  | "guest_no_payment"
  | "cancelled_guest"
  | "cancelled_owner"
  | "cancelled_weather"
  | "cancelled_admin"
  | "cancelled_platform"
  | "cancelled_other"
  | "other";

export type ReportBoat = {
  documentId: string | null;
  title: string | null;
  marina: string | null;
  ownerName: string | null;
  requests: number;
  bookings: number;
  cancelled: number;
  tripsValueCents: number;
  feeCents: number;
};

export type ReportOwner = {
  key: string | null;
  name: string | null;
  boats: number;
  requests: number;
  bookings: number;
  answered: number;
  noAnswer: number;
  declined: number;
  medianAnswerMinutes: number | null;
  ownerCancellations: number;
};

export type AdminReport = {
  ok: true;
  generatedAt: string;
  range: { from: string | null; to: string };
  currency: string;
  otherCurrencies: string[];
  money: {
    feesPaid: { count: number; cents: number };
    refunded: { count: number; cents: number };
    incomeCents: number;
    tripsValueCents: number;
    ownersCashCents: number;
  };
  requests: { total: number; bookings: number; outcomes: Partial<Record<ReportOutcome, number>> };
  boats: ReportBoat[];
  owners: ReportOwner[];
  refundsWaiting: number;
  paymentsNeedingReview: number;
  rows: ReportRow[];
  truncated: boolean;
};

// ---- Periods ----

export type ReportPreset = "this_month" | "last_month" | "this_year" | "all" | "custom";
export const REPORT_PRESETS: ReportPreset[] = ["this_month", "last_month", "this_year", "all", "custom"];

export const PRESET_LABELS: Record<ReportPreset, Record<ReportLang, string>> = {
  this_month: { ru: "Этот месяц", en: "This month", me: "Ovaj mjesec" },
  last_month: { ru: "Прошлый месяц", en: "Last month", me: "Prošli mjesec" },
  this_year: { ru: "Этот год", en: "This year", me: "Ova godina" },
  all: { ru: "Всё время", en: "All time", me: "Sve vrijeme" },
  custom: { ru: "Свой период", en: "Custom period", me: "Svoj period" },
};

function zonedParts(ms: number): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REPORT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

function offsetAt(ms: number): number {
  const p = zonedParts(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// Midnight of a calendar day in Montenegro, as an instant. Month and day may overflow (Date.UTC rules).
export function montenegroMidnight(year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month - 1, day);
  let t = guess - offsetAt(guess);
  const second = offsetAt(t);
  if (guess - second !== t) t = guess - second;
  return new Date(t);
}

export type ReportRange = { from: string | null; to: string };

export function presetRange(preset: Exclude<ReportPreset, "custom">, now: Date): ReportRange {
  const today = zonedParts(now.getTime());
  switch (preset) {
    case "this_month":
      return {
        from: montenegroMidnight(today.year, today.month, 1).toISOString(),
        to: montenegroMidnight(today.year, today.month + 1, 1).toISOString(),
      };
    case "last_month":
      return {
        from: montenegroMidnight(today.year, today.month - 1, 1).toISOString(),
        to: montenegroMidnight(today.year, today.month, 1).toISOString(),
      };
    case "this_year":
      return {
        from: montenegroMidnight(today.year, 1, 1).toISOString(),
        to: montenegroMidnight(today.year + 1, 1, 1).toISOString(),
      };
    case "all":
      return { from: null, to: montenegroMidnight(today.year, today.month, today.day + 1).toISOString() };
  }
}

// "2026-12-01".."2026-12-24", both days included. null when a date is missing or the order is wrong.
export function customRange(fromDay: string, toDay: string): ReportRange | null {
  const parse = (s: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
  };
  const a = parse(fromDay);
  const b = parse(toDay);
  if (!a || !b) return null;
  const from = montenegroMidnight(a.y, a.m, a.d);
  const to = montenegroMidnight(b.y, b.m, b.d + 1);
  if (from.getTime() >= to.getTime()) return null;
  return { from: from.toISOString(), to: to.toISOString() };
}

// "YYYY-MM-DD" of a moment in Montenegro, for date inputs and file names.
export function montenegroDay(iso: string | Date): string {
  const p = zonedParts(new Date(iso).getTime());
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

// "1 дек. 2026 – 31 дек. 2026" (the end is exclusive, so the day before it is shown); "за всё время".
export function periodText(range: { from: string | null; to: string }, lang: ReportLang): string {
  const fmt = new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "short", year: "numeric", timeZone: REPORT_TIME_ZONE });
  const last = new Date(new Date(range.to).getTime() - 1);
  if (!range.from) {
    const until = fmt.format(last);
    return lang === "ru" ? `За всё время, по ${until}` : lang === "me" ? `Za sve vrijeme, do ${until}` : `All time, up to ${until}`;
  }
  return `${fmt.format(new Date(range.from))} – ${fmt.format(last)}`;
}

// ---- Numbers ----

export function euros(cents: number, currency = "EUR", lang: ReportLang = "ru"): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(LOCALE[lang], {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function percent(part: number, whole: number): string {
  if (!whole) return "—";
  return `${Math.round((part / whole) * 100)}%`;
}

// "30 мин", "2 ч 15 мин", "1 д 3 ч"; "—" when the owner never answered.
export function answerTimeText(minutes: number | null, lang: ReportLang): string {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  const u = lang === "ru" ? { d: "д", h: "ч", m: "мин" } : lang === "me" ? { d: "d", h: "h", m: "min" } : { d: "d", h: "h", m: "min" };
  if (minutes < 60) return `${minutes} ${u.m}`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days} ${u.d}${hours ? ` ${hours} ${u.h}` : ""}`;
  return `${hours} ${u.h}${mins ? ` ${mins} ${u.m}` : ""}`;
}

// ---- What happened to requests ----

export type OutcomeTone = "neutral" | "good" | "bad";
export const OUTCOME_ORDER: ReportOutcome[] = [
  "waiting_owner",
  "waiting_payment",
  "confirmed",
  "completed",
  "paid_conflict",
  "declined",
  "owner_no_answer",
  "guest_no_payment",
  "cancelled_guest",
  "cancelled_owner",
  "cancelled_weather",
  "cancelled_admin",
  "cancelled_platform",
  "cancelled_other",
  "other",
];

export const OUTCOME_LABELS: Record<ReportOutcome, { tone: OutcomeTone } & Record<ReportLang, string>> = {
  waiting_owner: { tone: "neutral", ru: "Ждут ответа владельца", en: "Waiting for the owner", me: "Čekaju vlasnika" },
  waiting_payment: { tone: "neutral", ru: "Ждут оплаты гостем", en: "Waiting for the guest to pay", me: "Čekaju plaćanje gosta" },
  confirmed: { tone: "good", ru: "Подтверждены", en: "Confirmed", me: "Potvrđene" },
  completed: { tone: "good", ru: "Поездка состоялась", en: "Trip took place", me: "Vožnja održana" },
  paid_conflict: { tone: "bad", ru: "Оплачены, но время было занято", en: "Paid, but the time was taken", me: "Plaćene, ali termin zauzet" },
  declined: { tone: "neutral", ru: "Владелец отказал", en: "Owner declined", me: "Vlasnik odbio" },
  owner_no_answer: { tone: "bad", ru: "Владелец не ответил вовремя", en: "Owner did not answer in time", me: "Vlasnik nije odgovorio na vrijeme" },
  guest_no_payment: { tone: "neutral", ru: "Гость не оплатил", en: "Guest did not pay", me: "Gost nije platio" },
  cancelled_guest: { tone: "neutral", ru: "Отменил гость", en: "Cancelled by the guest", me: "Otkazao gost" },
  cancelled_owner: { tone: "bad", ru: "Отменил владелец", en: "Cancelled by the owner", me: "Otkazao vlasnik" },
  cancelled_weather: { tone: "neutral", ru: "Отменены из-за погоды", en: "Cancelled for weather", me: "Otkazane zbog vremena" },
  cancelled_admin: { tone: "neutral", ru: "Отменил администратор", en: "Cancelled by an admin", me: "Otkazao administrator" },
  cancelled_platform: { tone: "bad", ru: "Отменены из-за сбоя сайта", en: "Cancelled after a site error", me: "Otkazane zbog greške sajta" },
  cancelled_other: { tone: "neutral", ru: "Отменены (причина не указана)", en: "Cancelled (no reason)", me: "Otkazane (bez razloga)" },
  other: { tone: "neutral", ru: "Другое", en: "Other", me: "Ostalo" },
};

const CANCELLATION: Record<string, Record<ReportLang, string>> = {
  client: { ru: "гость", en: "guest", me: "gost" },
  guest_cancelled_pre_trip: { ru: "гость", en: "guest", me: "gost" },
  admin_cancelled: { ru: "администратор", en: "admin", me: "administrator" },
  admin_cancelled_after_payment: { ru: "администратор (после оплаты)", en: "admin (after payment)", me: "administrator (nakon plaćanja)" },
  owner: { ru: "владелец", en: "owner", me: "vlasnik" },
  owner_no_show: { ru: "владелец не пришёл", en: "owner did not show up", me: "vlasnik nije došao" },
  weather: { ru: "погода", en: "weather", me: "vrijeme" },
  admin: { ru: "администратор", en: "admin", me: "administrator" },
  platform_error: { ru: "сбой сайта", en: "site error", me: "greška sajta" },
};

// One short verdict per owner: what the admin should look at, if anything.
export function ownerVerdict(owner: ReportOwner, lang: ReportLang): { tone: "good" | "bad" | "neutral"; text: string } {
  const problems: string[] = [];
  if (owner.noAnswer) {
    problems.push(lang === "ru" ? `не ответил: ${owner.noAnswer}` : lang === "me" ? `nije odgovorio: ${owner.noAnswer}` : `no answer: ${owner.noAnswer}`);
  }
  if (owner.ownerCancellations) {
    problems.push(
      lang === "ru" ? `отменил брони: ${owner.ownerCancellations}` : lang === "me" ? `otkazao rezervacije: ${owner.ownerCancellations}` : `cancelled bookings: ${owner.ownerCancellations}`
    );
  }
  if (problems.length) {
    const head = lang === "ru" ? "Внимание" : lang === "me" ? "Pažnja" : "Check";
    return { tone: "bad", text: `${head}: ${problems.join(", ")}` };
  }
  if (owner.answered) return { tone: "good", text: lang === "ru" ? "Отвечает вовремя" : lang === "me" ? "Odgovara na vrijeme" : "Answers in time" };
  return { tone: "neutral", text: lang === "ru" ? "Пока нечего оценивать" : lang === "me" ? "Još nema šta da se ocijeni" : "Nothing to judge yet" };
}

// ---- Excel file ----
// Semicolons and decimal commas: what Excel expects in Russian and Montenegrin settings. A UTF-8 mark
// makes Excel read Cyrillic correctly. Cells that start like a formula are made plain text.

const CSV_HEADERS: Record<ReportLang, string[]> = {
  ru: [
    "Номер", "Заявка создана", "Поездка с", "Поездка до", "Лодка", "Марина", "Маршрут", "Владелец", "Гостей",
    "Режим", "Статус", "Полная цена", "Сбор Sharmar", "Наличными владельцу", "Валюта", "Сбор оплачен",
    "Дата оплаты сбора", "Возврат", "Дата возврата", "Кто отменил", "Ответ владельца", "Время ответа, мин",
  ],
  en: [
    "Reference", "Request sent", "Trip from", "Trip to", "Boat", "Marina", "Route", "Owner", "Guests",
    "Mode", "Status", "Full price", "Sharmar fee", "Cash to owner", "Currency", "Fee paid",
    "Fee paid on", "Refund", "Refunded on", "Cancelled by", "Owner answer", "Answer time, min",
  ],
  me: [
    "Broj", "Zahtjev poslat", "Vožnja od", "Vožnja do", "Plovilo", "Marina", "Ruta", "Vlasnik", "Gostiju",
    "Režim", "Status", "Puna cijena", "Naknada Sharmar", "Gotovina vlasniku", "Valuta", "Naknada plaćena",
    "Datum plaćanja naknade", "Povraćaj", "Datum povraćaja", "Ko je otkazao", "Odgovor vlasnika", "Vrijeme odgovora, min",
  ],
};

function csvDate(iso: string | null): string {
  if (!iso) return "";
  const p = zonedParts(Date.parse(iso));
  if (!Number.isFinite(p.year)) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(p.day)}.${two(p.month)}.${p.year} ${two(p.hour)}:${two(p.minute)}`;
}

function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function reportCsv(rows: ReportRow[], lang: ReportLang): string {
  const yes = lang === "ru" ? "да" : lang === "me" ? "da" : "yes";
  const no = lang === "ru" ? "нет" : lang === "me" ? "ne" : "no";
  const mode = (m: string | null) =>
    m === "instant"
      ? lang === "ru" ? "мгновенная" : lang === "me" ? "trenutna" : "instant"
      : m === "request"
        ? lang === "ru" ? "по запросу" : lang === "me" ? "na zahtjev" : "on request"
        : m ?? "";
  const refund = (s: string) =>
    s === "required"
      ? lang === "ru" ? "нужен" : lang === "me" ? "potreban" : "needed"
      : s === "completed"
        ? lang === "ru" ? "сделан" : lang === "me" ? "urađen" : "done"
        : "";
  const decision = (d: ReportRow["ownerDecision"]) =>
    d === "approved"
      ? lang === "ru" ? "одобрил" : lang === "me" ? "odobrio" : "approved"
      : d === "declined"
        ? lang === "ru" ? "отказал" : lang === "me" ? "odbio" : "declined"
        : "";
  const lines = [CSV_HEADERS[lang].map(csvCell).join(";")];
  for (const r of rows) {
    const answerMinutes =
      r.createdAt && r.ownerDecidedAt ? Math.max(0, Math.round((Date.parse(r.ownerDecidedAt) - Date.parse(r.createdAt)) / 60_000)) : null;
    lines.push(
      [
        r.reference,
        csvDate(r.createdAt),
        csvDate(r.tripStart),
        csvDate(r.tripEnd),
        r.boatTitle,
        r.marina,
        r.route,
        r.ownerName,
        r.guests,
        mode(r.bookingMode),
        bookingStatusLabel(lang, r.status),
        csvAmount(r.totalCents),
        csvAmount(r.feeCents),
        csvAmount(r.ownerCashCents),
        r.currency,
        r.feePaidCents > 0 ? yes : no,
        csvDate(r.feePaidAt),
        refund(r.refundStatus),
        csvDate(r.refundCompletedAt),
        r.status === "cancelled" ? (r.cancellationReason ? CANCELLATION[r.cancellationReason]?.[lang] : null) ?? (lang === "ru" ? "не указано" : lang === "me" ? "nije navedeno" : "not stated") : "",
        decision(r.ownerDecision),
        answerMinutes,
      ]
        .map(csvCell)
        .join(";")
    );
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function reportFileName(range: { from: string | null; to: string }): string {
  const last = montenegroDay(new Date(new Date(range.to).getTime() - 1));
  return range.from ? `sharmar-report-${montenegroDay(range.from)}-${last}.csv` : `sharmar-report-all-${last}.csv`;
}
