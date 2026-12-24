// Admin "Today": one list of things to do now, the most urgent first (admin restructure 24.12.2026).
// Each item is one plain sentence and a link to the place where it is done.
import { ATTENTION_LABELS, adminTripRange, type AdminBookingRow } from "./adminBookings";
import { ownerDisplayName, ownerNeedsReview, ownerNeedsWhatsApp, type AdminLang } from "./adminOwners";

type JsonRecord = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

export type TodaySection = "bookings" | "owners" | "boats";
export type TodayItem = {
  key: string;
  tone: "red" | "yellow";
  group: "bookings" | "owners" | "boats" | "errors";
  title: string;
  detail: string;
  target: { section: TodaySection; query?: string; sub?: "boats" | "routes" | "translations" };
};

export type TodayBoat = { documentId: string; title: string; pendingReview: boolean; pendingRoutes: number; blockers: string[] };
export type TodayTranslationJob = { boatDocumentId: string; boatTitle: string; status: string; lastError?: string | null };

const T = {
  ru: {
    checkOwner: (n: string) => `Проверить владельца: ${n}`,
    docsUploaded: "Загружены документы, нужно решение",
    confirmWa: (n: string) => `Подтвердить WhatsApp: ${n}`,
    waHint: (num: string) => `Написать на ${num} и отметить номер подтверждённым`,
    checkBoat: (b: string) => `Проверить лодку: ${b}`,
    checkRoutes: (b: string, n: number) => `Проверить маршруты лодки ${b}: ${n}`,
    boatBlocked: (b: string) => `Лодка не публикуется: ${b}`,
    translation: (b: string) => `Перевод не готов: ${b}`,
    translationFailed: "ИИ не смог перевести, нужен повтор или ручная правка",
    translationReview: "Перевод сделан с замечаниями, проверьте текст",
    payment: (ref: string) => `Проблема с оплатой: ${ref}`,
    paymentDetail: "Оплата требует ручной проверки",
  },
  en: {
    checkOwner: (n: string) => `Review owner: ${n}`,
    docsUploaded: "Documents uploaded, a decision is needed",
    confirmWa: (n: string) => `Confirm WhatsApp: ${n}`,
    waHint: (num: string) => `Message ${num} and mark the number as confirmed`,
    checkBoat: (b: string) => `Review boat: ${b}`,
    checkRoutes: (b: string, n: number) => `Review routes of ${b}: ${n}`,
    boatBlocked: (b: string) => `Boat cannot be published: ${b}`,
    translation: (b: string) => `Translation not ready: ${b}`,
    translationFailed: "The AI could not translate; retry or edit by hand",
    translationReview: "Translated with remarks; check the text",
    payment: (ref: string) => `Payment problem: ${ref}`,
    paymentDetail: "The payment needs a manual check",
  },
  me: {
    checkOwner: (n: string) => `Provjeriti vlasnika: ${n}`,
    docsUploaded: "Dokumenti postavljeni, potrebna je odluka",
    confirmWa: (n: string) => `Potvrditi WhatsApp: ${n}`,
    waHint: (num: string) => `Pisati na ${num} i označiti broj kao potvrđen`,
    checkBoat: (b: string) => `Provjeriti plovilo: ${b}`,
    checkRoutes: (b: string, n: number) => `Provjeriti rute plovila ${b}: ${n}`,
    boatBlocked: (b: string) => `Plovilo se ne može objaviti: ${b}`,
    translation: (b: string) => `Prevod nije spreman: ${b}`,
    translationFailed: "AI nije uspio prevesti; ponovite ili uredite ručno",
    translationReview: "Prevedeno uz napomene; provjerite tekst",
    payment: (ref: string) => `Problem s plaćanjem: ${ref}`,
    paymentDetail: "Plaćanje traži ručnu provjeru",
  },
};

const PAYMENT_PROBLEMS = new Set(["paid_needs_review", "succeeded_needs_review", "paid_conflict", "failed", "needs_review"]);

export function buildTodayItems(input: {
  lang: AdminLang;
  bookings: AdminBookingRow[];
  owners: JsonRecord[];
  boats: TodayBoat[];
  translationJobs: TodayTranslationJob[];
  payments: JsonRecord[];
}): TodayItem[] {
  const { lang } = input;
  const t = T[lang];
  const items: TodayItem[] = [];

  for (const row of input.bookings.filter((r) => r.attention.length)) {
    const reasons = row.attention.map((a) => ATTENTION_LABELS[a][lang]).join(" · ");
    const errorOnly = row.attention.every((a) => a === "message_failed" || a === "paid_conflict");
    items.push({
      key: `booking-${row.id}`,
      tone: "red",
      group: errorOnly ? "errors" : "bookings",
      title: `${row.reference} · ${reasons}`,
      detail: [[row.boatTitle, row.routeTitle].filter(Boolean).join(" · "), adminTripRange(row.tripStart, row.tripEnd, lang), row.guest.name]
        .filter(Boolean)
        .join(" · "),
      target: { section: "bookings", query: row.reference },
    });
  }

  for (const owner of input.owners) {
    const name = ownerDisplayName(owner, lang);
    const query = text(owner.email) || name;
    if (ownerNeedsReview(owner)) {
      items.push({ key: `owner-${text(owner.profile_id ?? owner.id)}`, tone: "yellow", group: "owners", title: t.checkOwner(name), detail: t.docsUploaded, target: { section: "owners", query } });
    }
    if (ownerNeedsWhatsApp(owner)) {
      items.push({
        key: `owner-wa-${text(owner.profile_id ?? owner.id)}`,
        tone: "yellow",
        group: "owners",
        title: t.confirmWa(name),
        detail: t.waHint(text(owner.whatsapp_number)),
        target: { section: "owners", query },
      });
    }
  }

  for (const boat of input.boats) {
    if (boat.pendingReview) {
      items.push({ key: `boat-${boat.documentId}`, tone: "yellow", group: "boats", title: t.checkBoat(boat.title), detail: boat.blockers[0] ?? "", target: { section: "boats", query: boat.title, sub: "boats" } });
    }
    if (boat.pendingRoutes > 0) {
      items.push({ key: `routes-${boat.documentId}`, tone: "yellow", group: "boats", title: t.checkRoutes(boat.title, boat.pendingRoutes), detail: "", target: { section: "boats", query: boat.title, sub: "routes" } });
    }
  }

  for (const job of input.translationJobs.filter((j) => j.status === "failed" || j.status === "needs_review")) {
    items.push({
      key: `translation-${job.boatDocumentId}`,
      tone: job.status === "failed" ? "red" : "yellow",
      group: "errors",
      title: t.translation(job.boatTitle || job.boatDocumentId),
      detail: job.status === "failed" ? t.translationFailed : t.translationReview,
      target: { section: "boats", query: job.boatTitle, sub: "translations" },
    });
  }

  for (const payment of input.payments.filter((p) => PAYMENT_PROBLEMS.has(text(p.status)))) {
    const ref = text(payment.booking_reference) || text(payment.provider_intent_id) || `#${text(payment.id)}`;
    items.push({ key: `payment-${text(payment.id)}`, tone: "red", group: "errors", title: t.payment(ref), detail: [text(payment.boat_title), t.paymentDetail].filter(Boolean).join(" · "), target: { section: "bookings", query: text(payment.booking_reference) || undefined } });
  }

  const order = { red: 0, yellow: 1 } as const;
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}
