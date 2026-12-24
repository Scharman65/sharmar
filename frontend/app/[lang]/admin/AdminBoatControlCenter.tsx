"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lang } from "@/i18n";
import { boatNextStep } from "@/lib/adminBoatStatus";
import {
  REQUIRED_ADMIN_LOCALES,
  localeLabel,
  strapiLocaleFromLang,
  resolveLogicalBoatSourceLocale,
  asNumber,
  asText,
  type LogicalBoat,
  type JsonRecord,
} from "@/lib/adminUnifiedBoatWorkflow";
import {
  buildAdminMarketplaceControlCenter,
  type AdminMarketplaceBoatRow,
  type AdminMarketplaceBookingHealth,
  type AdminMarketplaceMarinaGroup,
  type AdminMarketplacePeriod,
  type AdminMarketplaceSystemHealth,
  type AdminMarketplaceMoneyTotals,
  type AdminMarketplacePreviewCompleteness,
} from "@/lib/adminMarketplaceControlCenter";
import AdminCrudManager from "./AdminCrudManager";
import AdminAutoTranslation from "./AdminAutoTranslation";
import { translationProblemLines, type TranslationJob } from "@/lib/adminAutoTranslation";
import { vesselTypeLabel } from "@/lib/boatClassification";
import { bookingReference } from "@/lib/bookingReference";
import { bookingStatusLabel } from "@/lib/bookingStatusLabels";
import { ownerDateTimeText } from "@/lib/ownerDashboardLabels";
import { adminMoney } from "@/lib/adminBookings";

type Props = {
  lang: Lang;
  logicalBoats: LogicalBoat[];
  rawBoats: JsonRecord[];
  bookingRequests: JsonRecord[];
  payments: JsonRecord[];
  collectionCompleteness?: JsonRecord | null;
  owners: JsonRecord[];
  boatMessages: Record<string, string>;
  pendingBoatAction: string | null;
  onTranslateAndReview: (boat: LogicalBoat) => void | Promise<void>;
  onPublish: (boat: LogicalBoat) => void | Promise<void>;
  onRefresh: () => void | Promise<void>;
};

type ServerAnalyticsSummary = {
  bookingRequests?: number;
  confirmedBookings?: number;
  paidBookings?: number;
  pendingPaymentAttempts?: number;
  failedPaymentAttempts?: number;
  cancellations?: number;
  paymentsNeedingReview?: number;
  externalRefundRequired?: number;
  externalRefundCompleted?: number;
};

type ServerAnalyticsBoat = {
  documentId?: string | null;
  summary?: ServerAnalyticsSummary;
};

type ServerAnalytics = {
  ok?: boolean;
  summary?: ServerAnalyticsSummary;
  boats?: ServerAnalyticsBoat[];
  financialByCurrency?: Record<string, Record<string, string | null>>;
};

const LOGICAL_BOAT_PAGE_SIZE = 25;

const missing = {
  ru: "Нет данных",
  en: "No data",
  me: "Nema podataka",
} satisfies Record<Lang, string>;

const copy = {
  ru: {
    title: "Центр управления лодками",
    period: "Период",
    search: "Поиск",
    marina: "Марина",
    state: "Состояние",
    all: "Все",
    allTime: "Всё время",
    missingMarina: "Марина не указана",
    logicalBoats: "Логические лодки",
    requests: "Запросы",
    awaitingOwner: "Ждут владельца",
    confirmed: "Подтверждённые",
    paid: "Оплаченные",
    pendingPayment: "Начатые оплаты",
    cancelledRefunded: "Отмены",
    paymentErrors: "Ошибки оплаты",
    reviewPayments: "Платежи на проверке",
    externalRefundRequired: "Нужен внешний возврат",
    externalRefundCompleted: "Внешний возврат завершён",
    externalRefundNone: "Внешний возврат не нужен",
    previewUnavailable: "Предпросмотр неполный",
    bookingPreviewUnavailable: "Данные бронирований в предпросмотре неполные",
    paymentPreviewUnavailable: "Данные платежей в предпросмотре неполные",
    financialPreviewUnavailable: "Финансовые данные недоступны: предпросмотр неполный",
    analyticsLoading: "Загрузка аналитики...",
    analyticsError: "Аналитика недоступна",
    financial: "Суммы",
    fee: "Комиссия Sharmar",
    payout: "Выплаты владельцам",
    moderation: "Модерация",
    routes: "Маршруты",
    bookings: "Брони",
    paidAmount: "Оплачено",
    photos: "Фотографии",
    characteristics: "Характеристики",
    blockers: "Блокеры",
    locales: "Языковые версии",
    linkedRoutes: "Связанные маршруты",
    payments: "Бронирования и оплаты",
    latestRequests: "Последние запросы",
    owner: "Владелец",
    ownerStatus: "Статус владельца",
    paymentRecords: "Платёжные записи",
    provider: "Провайдер",
    providerTransaction: "ID транзакции/intent",
    paymentStatus: "Статус платежа",
    amount: "Сумма",
    currency: "Валюта",
    webhookReceivedAt: "Webhook получен",
    createdAt: "Создано",
    updatedAt: "Обновлено",
    needsReview: "Нужна проверка",
    email: "Email",
    phone: "Телефон",
    whatsapp: "WhatsApp",
    viber: "Viber",
    translateReview: "Перевести и проверить",
    publish: "Опубликовать",
    fullEditor: "Полный редактор переводов",
    loading: "Загрузка...",
    technical: "Техническое обслуживание лодок",
    technicalNote: "Сырые строки Strapi и опасные сервисные действия доступны только здесь.",
    systemLegend: "Состояние системы",
    bookingLegend: "Состояние бронирования/оплаты",
    boat: "Лодка",
    empty: "Нет данных для отображения.",
    pagination: "Страницы лодок",
    previous: "Назад",
    next: "Вперёд",
    page: "Страница",
    of: "из",
    total: "всего",
  },
  en: {
    title: "Boat control center",
    period: "Period",
    search: "Search",
    marina: "Marina",
    state: "State",
    all: "All",
    allTime: "All time",
    missingMarina: "Marina not specified",
    logicalBoats: "Logical boats",
    requests: "Requests",
    awaitingOwner: "Awaiting owner",
    confirmed: "Confirmed",
    paid: "Paid",
    pendingPayment: "Started payments",
    cancelledRefunded: "Cancellations",
    paymentErrors: "Payment errors",
    reviewPayments: "Payments needing review",
    externalRefundRequired: "External refund required",
    externalRefundCompleted: "External refund completed",
    externalRefundNone: "No external refund",
    previewUnavailable: "Preview data incomplete",
    bookingPreviewUnavailable: "Booking preview data is incomplete",
    paymentPreviewUnavailable: "Payment preview data is incomplete",
    financialPreviewUnavailable: "Financial data unavailable: preview data incomplete",
    analyticsLoading: "Loading analytics...",
    analyticsError: "Analytics unavailable",
    financial: "Amounts",
    fee: "Sharmar fee",
    payout: "Owner payouts",
    moderation: "Moderation",
    routes: "Routes",
    bookings: "Bookings",
    paidAmount: "Paid amount",
    photos: "Photos",
    characteristics: "Characteristics",
    blockers: "Blockers",
    locales: "Language versions",
    linkedRoutes: "Linked routes",
    payments: "Bookings and payments",
    latestRequests: "Latest requests",
    owner: "Owner",
    ownerStatus: "Owner status",
    paymentRecords: "Payment records",
    provider: "Provider",
    providerTransaction: "Transaction/intent ID",
    paymentStatus: "Payment status",
    amount: "Amount",
    currency: "Currency",
    webhookReceivedAt: "Webhook received",
    createdAt: "Created",
    updatedAt: "Updated",
    needsReview: "Needs review",
    email: "Email",
    phone: "Phone",
    whatsapp: "WhatsApp",
    viber: "Viber",
    translateReview: "Translate and review",
    publish: "Publish",
    fullEditor: "Full translation editor",
    loading: "Loading...",
    technical: "Technical boat maintenance",
    technicalNote: "Raw Strapi rows and dangerous service actions are available only here.",
    systemLegend: "System state",
    bookingLegend: "Booking/payment state",
    boat: "Boat",
    empty: "No data to show.",
    pagination: "Boat pages",
    previous: "Previous",
    next: "Next",
    page: "Page",
    of: "of",
    total: "total",
  },
  me: {
    title: "Centar za upravljanje plovilima",
    period: "Period",
    search: "Pretraga",
    marina: "Marina",
    state: "Stanje",
    all: "Sve",
    allTime: "Sve vrijeme",
    missingMarina: "Marina nije navedena",
    logicalBoats: "Logička plovila",
    requests: "Zahtjevi",
    awaitingOwner: "Čekaju vlasnika",
    confirmed: "Potvrđeno",
    paid: "Plaćeno",
    pendingPayment: "Započeta plaćanja",
    cancelledRefunded: "Otkazano",
    paymentErrors: "Greške plaćanja",
    reviewPayments: "Plaćanja za provjeru",
    externalRefundRequired: "Potreban spoljašnji povrat",
    externalRefundCompleted: "Spoljašnji povrat završen",
    externalRefundNone: "Spoljašnji povrat nije potreban",
    previewUnavailable: "Podaci pregleda nijesu potpuni",
    bookingPreviewUnavailable: "Podaci bukiranja u pregledu nijesu potpuni",
    paymentPreviewUnavailable: "Podaci plaćanja u pregledu nijesu potpuni",
    financialPreviewUnavailable: "Finansijski podaci nijesu dostupni: pregled nije potpun",
    analyticsLoading: "Učitavanje analitike...",
    analyticsError: "Analitika nije dostupna",
    financial: "Iznosi",
    fee: "Sharmar provizija",
    payout: "Isplate vlasnicima",
    moderation: "Moderacija",
    routes: "Rute",
    bookings: "Bukiranja",
    paidAmount: "Plaćeni iznos",
    photos: "Fotografije",
    characteristics: "Karakteristike",
    blockers: "Blokatori",
    locales: "Jezičke verzije",
    linkedRoutes: "Povezane rute",
    payments: "Bukiranja i plaćanja",
    latestRequests: "Posljednji zahtjevi",
    owner: "Vlasnik",
    ownerStatus: "Status vlasnika",
    paymentRecords: "Zapisi plaćanja",
    provider: "Provajder",
    providerTransaction: "ID transakcije/intenta",
    paymentStatus: "Status plaćanja",
    amount: "Iznos",
    currency: "Valuta",
    webhookReceivedAt: "Webhook primljen",
    createdAt: "Kreirano",
    updatedAt: "Ažurirano",
    needsReview: "Potrebna provjera",
    email: "Email",
    phone: "Telefon",
    whatsapp: "WhatsApp",
    viber: "Viber",
    translateReview: "Prevedi i provjeri",
    publish: "Objavi",
    fullEditor: "Puni editor prevoda",
    loading: "Učitavanje...",
    technical: "Tehničko održavanje plovila",
    technicalNote: "Sirovi Strapi redovi i opasne servisne radnje dostupni su samo ovdje.",
    systemLegend: "Stanje sistema",
    bookingLegend: "Stanje bukiranja/plaćanja",
    boat: "Plovilo",
    empty: "Nema podataka za prikaz.",
    pagination: "Stranice plovila",
    previous: "Prethodna",
    next: "Sljedeća",
    page: "Stranica",
    of: "od",
    total: "ukupno",
  },
} satisfies Record<Lang, Record<string, string>>;

const systemLabels: Record<Lang, Record<AdminMarketplaceSystemHealth, string>> = {
  ru: { green: "Система в порядке", yellow: "Есть проблемы данных", red: "Заблокировано", gray: "Нет данных" },
  en: { green: "System OK", yellow: "Data issues", red: "Blocked", gray: "No data" },
  me: { green: "Sistem je u redu", yellow: "Problemi sa podacima", red: "Blokirano", gray: "Nema podataka" },
};

const stateFilterLabels: Record<Lang, Record<"green" | "yellow" | "red" | "blue" | "gray", string>> = {
  ru: {
    green: "Система в порядке",
    yellow: "Требует внимания",
    red: "Заблокировано",
    blue: "Новый запрос",
    gray: "Нет данных",
  },
  en: {
    green: "System OK",
    yellow: "Needs attention",
    red: "Blocked",
    blue: "New request",
    gray: "No data",
  },
  me: {
    green: "Sistem je u redu",
    yellow: "Zahtijeva pažnju",
    red: "Blokirano",
    blue: "Novi zahtjev",
    gray: "Nema podataka",
  },
};

const bookingLabels: Record<Lang, Record<AdminMarketplaceBookingHealth, string>> = {
  ru: { red: "Ошибка/отмена", yellow: "Ожидает действия", green: "Оплачено или подтверждено", blue: "Новый запрос", gray: "Нет активности" },
  en: { red: "Error/cancel", yellow: "Waiting for action", green: "Paid or confirmed", blue: "New request", gray: "No activity" },
  me: { red: "Greška/otkaz", yellow: "Čeka radnju", green: "Plaćeno ili potvrđeno", blue: "Novi zahtjev", gray: "Bez aktivnosti" },
};

function display(value: unknown, lang: Lang): string {
  const text = asText(value);
  if (!text) return missing[lang];
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
      const locale = lang === "ru" ? "ru-RU" : lang === "me" ? "sr-Latn-ME" : "en-GB";
      return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(date);
    }
  }
  return text;
}

function mediaList(row: JsonRecord): string[] {
  const cover = asText(row.cover_url);
  const images = Array.isArray(row.image_urls) ? row.image_urls.map(asText).filter(Boolean) : [];
  return Array.from(new Set([cover, ...images].filter(Boolean)));
}

function routeMediaList(row: JsonRecord): string[] {
  const cover = asText(row.cover_url);
  const images = Array.isArray(row.gallery_urls) ? row.gallery_urls.map(asText).filter(Boolean) : [];
  return Array.from(new Set([cover, ...images].filter(Boolean)));
}

function amountLines(financialByCurrency: Record<string, AdminMarketplaceMoneyTotals>, field: keyof AdminMarketplaceMoneyTotals): string {
  const lines = Object.values(financialByCurrency)
    .map((totals) => {
      const value = totals[field];
      return typeof value === "number" && value > 0 ? `${value.toFixed(2)} ${totals.currency}` : "";
    })
    .filter(Boolean);
  return lines.length ? lines.join(" · ") : "";
}

function paymentAmountLines(financialByCurrency: Record<string, AdminMarketplaceMoneyTotals>): string {
  const lines = Object.values(financialByCurrency)
    .map((totals) => totals.paymentAmountMajor > 0 ? `${totals.paymentAmountMajor.toFixed(2)} ${totals.currency}` : "")
    .filter(Boolean);
  return lines.length ? lines.join(" · ") : "";
}

function serverAmountLines(
  financialByCurrency: ServerAnalytics["financialByCurrency"] | undefined,
  field: string,
): string {
  if (!financialByCurrency) return "";
  return Object.entries(financialByCurrency)
    .map(([currency, totals]) => {
      const value = totals[field];
      return value && value !== "0" && value !== "0.00" ? `${value} ${currency}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}

function serverCentsLines(
  financialByCurrency: ServerAnalytics["financialByCurrency"] | undefined,
  field: string,
): string {
  if (!financialByCurrency) return "";
  return Object.entries(financialByCurrency)
    .map(([currency, totals]) => {
      const value = totals[field];
      return value && value !== "0" ? `${value} ${currency} cents` : "";
    })
    .filter(Boolean)
    .join(" · ");
}

function externalRefundStatus(row: JsonRecord): "none" | "required" | "completed" {
  const status = asText(row.external_refund_status ?? row.externalRefundStatus).toLowerCase();
  if (status === "required" || status === "completed") return status;
  return "none";
}

function paymentProvider(payment: JsonRecord): string {
  return asText(payment.provider);
}

function paymentProviderTransactionId(payment: JsonRecord): string {
  return (
    asText(payment.provider_intent_id ?? payment.providerIntentId) ||
    asText(payment.provider_transaction_id ?? payment.providerTransactionId) ||
    asText(payment.provider_payment_id ?? payment.providerPaymentId) ||
    asText(payment.payment_intent_id ?? payment.paymentIntentId)
  );
}

function paymentStatus(payment: JsonRecord): string {
  return asText(payment.status ?? payment.provider_status ?? payment.providerStatus);
}

function paymentRecordKey(payment: JsonRecord, fallbackIndex: number): string {
  const provider = paymentProvider(payment).toLowerCase() || "payment";
  const transactionId = paymentProviderTransactionId(payment);
  const rowId = asText(payment.id) || String(asNumber(payment.id) ?? "");
  if (transactionId && rowId) return `${provider}:${transactionId}:row:${rowId}`;
  if (transactionId) return `${provider}:${transactionId}:row:${fallbackIndex}`;
  if (rowId) return `${provider}:row:${rowId}`;
  return `${provider}:row:${fallbackIndex}`;
}

function paymentAmountMajor(payment: JsonRecord): string {
  const cents = asNumber(payment.amount_cents) ?? asNumber(payment.amountCents);
  return cents === null ? "" : (Math.trunc(cents) / 100).toFixed(2);
}

function paymentReviewRequired(payment: JsonRecord): boolean {
  const status = paymentStatus(payment).toLowerCase();
  const reviewStatus = asText(payment.review_status ?? payment.reviewStatus).toLowerCase();
  return status === "succeeded_needs_review" || status === "needs_review" || reviewStatus === "needs_review";
}

function paymentDateField(payment: JsonRecord, ui: Record<string, string>) {
  const webhook = asText(payment.webhook_received_at ?? payment.webhookReceivedAt);
  if (webhook) return { label: ui.webhookReceivedAt, value: webhook };
  const created = asText(payment.created_at ?? payment.createdAt);
  if (created) return { label: ui.createdAt, value: created };
  return { label: ui.updatedAt, value: asText(payment.updated_at ?? payment.updatedAt) };
}

function healthDot(label: string, health: AdminMarketplaceSystemHealth | AdminMarketplaceBookingHealth) {
  return (
    <span className={`health-dot ${health}`} title={label} aria-label={label}>
      <span aria-hidden="true" />
      <small>{label}</small>
    </span>
  );
}

const moderationStatusLabels: Record<Lang, Record<string, string>> = {
  ru: { draft: "Черновик", submitted: "Ожидает проверки", under_review: "На проверке", needs_changes: "Требует доработки", documents_uploaded: "Документы ожидают проверки", approved: "Готов к публикации", published: "Опубликовано", rejected: "Отклонено", archived: "В архиве" },
  en: { draft: "Draft", submitted: "Awaiting review", under_review: "Under review", needs_changes: "Needs changes", documents_uploaded: "Documents awaiting review", approved: "Ready to publish", published: "Published", rejected: "Rejected", archived: "Archived" },
  me: { draft: "Nacrt", submitted: "Čeka provjeru", under_review: "U provjeri", needs_changes: "Potrebna dorada", documents_uploaded: "Dokumenti čekaju provjeru", approved: "Spremno za objavu", published: "Objavljeno", rejected: "Odbijeno", archived: "Arhivirano" },
};

const noBlockers = { ru: "Нет блокеров", en: "No blockers", me: "Nema blokera" } satisfies Record<Lang, string>;

const guestsWord = { ru: "гостей", en: "guests", me: "gostiju" } satisfies Record<Lang, string>;

// Owner verification statuses (the boat labels said "Ready to publish" for an approved owner).
const ownerStatusLabels: Record<Lang, Record<string, string>> = {
  ru: { new: "Новый", email_verified: "Email подтверждён", whatsapp_verified: "WhatsApp подтверждён", documents_uploaded: "Документы загружены", under_review: "На проверке", approved: "Одобрен", rejected: "Отклонён", blocked: "Заблокирован" },
  en: { new: "New", email_verified: "Email verified", whatsapp_verified: "WhatsApp verified", documents_uploaded: "Documents uploaded", under_review: "Under review", approved: "Approved", rejected: "Rejected", blocked: "Blocked" },
  me: { new: "Novi", email_verified: "Email potvrđen", whatsapp_verified: "WhatsApp potvrđen", documents_uploaded: "Dokumenti postavljeni", under_review: "U provjeri", approved: "Odobren", rejected: "Odbijen", blocked: "Blokiran" },
};

function ownerStatusLabel(value: unknown, lang: Lang): string {
  const status = asText(value);
  return ownerStatusLabels[lang][status] ?? (status || missing[lang]);
}

// Refund markers only make sense once money was paid (or a refund was already marked).
const PAID_REQUEST_STATUSES = new Set(["paid_pending_owner", "confirmed", "completed", "paid_conflict", "paid_needs_review"]);
function refundRelevant(request: JsonRecord): boolean {
  if (externalRefundStatus(request) !== "none") return true;
  if (PAID_REQUEST_STATUSES.has(asText(request.status))) return true;
  return asText(request.cancellation_reason).includes("after_payment");
}

function moderationStatusLabel(value: unknown, lang: Lang): string {
  const status = asText(value);
  const label = moderationStatusLabels[lang][status] ?? status;
  return label || missing[lang];
}

// Plain words instead of "OK" and bare numbers in the boat list (admin restructure 24.12.2026).
const textFilled = { ru: "название заполнено", en: "title filled in", me: "naziv popunjen" } satisfies Record<Lang, string>;
const textMissing = { ru: "нет названия", en: "no title", me: "nema naziva" } satisfies Record<Lang, string>;
const routeReady = { ru: "готов", en: "ready", me: "spremna" } satisfies Record<Lang, string>;
const routeNotReady = { ru: "не готов", en: "not ready", me: "nije spremna" } satisfies Record<Lang, string>;

function routesCountText(count: number, lang: Lang): string {
  if (lang === "en") return `${count} ${count === 1 ? "route" : "routes"}`;
  if (lang === "me") return `${count} ${count === 1 ? "ruta" : "rute"}`;
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "маршрут" : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "маршрута" : "маршрутов";
  return `${count} ${word}`;
}

const paymentStatusLabels: Record<Lang, Record<string, string>> = {
  ru: { created: "Создан", pending: "Ожидает", checkout_created: "Начата оплата", processing: "Обрабатывается", requires_capture: "Ждёт подтверждения", succeeded: "Оплачено", paid_needs_review: "Оплачено, нужна проверка", succeeded_needs_review: "Оплачено, нужна проверка", failed: "Ошибка оплаты", canceled: "Отменён", cancelled: "Отменён", refunded: "Возвращён" },
  en: { created: "Created", pending: "Pending", checkout_created: "Checkout started", processing: "Processing", requires_capture: "Awaiting capture", succeeded: "Paid", paid_needs_review: "Paid, needs review", succeeded_needs_review: "Paid, needs review", failed: "Payment failed", canceled: "Cancelled", cancelled: "Cancelled", refunded: "Refunded" },
  me: { created: "Kreirano", pending: "Na čekanju", checkout_created: "Plaćanje započeto", processing: "U obradi", requires_capture: "Čeka potvrdu", succeeded: "Plaćeno", paid_needs_review: "Plaćeno, treba provjera", succeeded_needs_review: "Plaćeno, treba provjera", failed: "Greška plaćanja", canceled: "Otkazano", cancelled: "Otkazano", refunded: "Vraćeno" },
};

function paymentStatusText(status: string, lang: Lang): string {
  return paymentStatusLabels[lang][status] ?? (status || missing[lang]);
}

function localeStatus(row: JsonRecord | null, lang: Lang): string {
  if (!row) return missing[lang];
  const status = asText(row.moderation_status ?? row.state) || (asText(row.publishedAt) ? "published" : "");
  const titleReady = Boolean(asText(row.title));
  const slugReady = Boolean(asText(row.slug));
  return `${moderationStatusLabel(status, lang)} · ${titleReady && slugReady ? textFilled[lang] : textMissing[lang]}`;
}

function ownerKey(row: JsonRecord): string | null {
  const idText = (value: unknown) => {
    const text = asText(value);
    if (text) return text;
    const number = asNumber(value);
    return number === null ? "" : String(number);
  };

  return (
    idText(row.owner_profile_id) ||
    idText(row.profile_id) ||
    idText(row.id) ||
    idText(row.owner_user_id) ||
    idText(row.user_id) ||
    idText(row.created_by_id) ||
    null
  );
}

function findOwner(boat: LogicalBoat, owners: JsonRecord[]): JsonRecord | null {
  const keys = new Set(boat.rows.map(ownerKey).filter(Boolean));
  return owners.find((owner) => {
    const candidates = [
      ownerKey(owner),
    ].filter(Boolean);
    return candidates.some((key) => keys.has(key));
  }) ?? null;
}

function ownerContact(boat: LogicalBoat, owners: JsonRecord[]) {
  const owner = findOwner(boat, owners);
  const rows = [boat.primary, ...boat.rows, owner].filter((row): row is JsonRecord => Boolean(row));
  const first = (...fields: string[]) => {
    for (const row of rows) {
      for (const field of fields) {
        const value = asText(row[field]);
        if (value) return value;
      }
    }
    return "";
  };

  return {
    name: first("owner_display_name", "display_name", "owner_username", "username"),
    email: first("owner_email", "email"),
    phone: first("owner_phone", "phone"),
    whatsapp: first("owner_whatsapp", "whatsapp", "whatsapp_number", "owner_phone", "phone"),
    viber: first("owner_viber", "viber", "viber_number"),
    status: first("owner_status", "verification_status"),
  };
}

function collectionComplete(
  collectionCompleteness: JsonRecord | null | undefined,
  key: keyof AdminMarketplacePreviewCompleteness,
): boolean {
  const collection = collectionCompleteness?.[key];
  return typeof collection === "object" &&
    collection !== null &&
    !Array.isArray(collection) &&
    (collection as JsonRecord).complete === true;
}

function initiallyOpen(row: AdminMarketplaceBoatRow): boolean {
  const statuses = row.boat.rows.map((boatRow) => asText(boatRow.moderation_status ?? boatRow.state).toLowerCase());
  return row.dataQualityIssues.length > 0 || statuses.some((status) => ["submitted", "under_review", "rejected"].includes(status));
}

function paginateMarinaGroups(
  groups: AdminMarketplaceMarinaGroup[],
  page: number,
  pageSize: number,
): AdminMarketplaceMarinaGroup[] {
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  let seen = 0;

  return groups
    .map((group) => {
      const nextBoats = group.boats.filter(() => {
        const visible = seen >= start && seen < end;
        seen += 1;
        return visible;
      });
      return { ...group, boats: nextBoats };
    })
    .filter((group) => group.boats.length > 0);
}

export default function AdminBoatControlCenter({
  lang,
  logicalBoats,
  rawBoats,
  bookingRequests,
  payments,
  collectionCompleteness,
  owners,
  boatMessages,
  pendingBoatAction,
  onTranslateAndReview,
  onPublish,
  onRefresh,
}: Props) {
  const ui = copy[lang];
  const [period, setPeriod] = useState<AdminMarketplacePeriod>(30);
  const [search, setSearch] = useState("");
  const [marina, setMarina] = useState("all");
  const [state, setState] = useState("all");
  const [serverAnalytics, setServerAnalytics] = useState<ServerAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [analyticsReload, setAnalyticsReload] = useState(0);
  const [markerPending, setMarkerPending] = useState<string | null>(null);
  const [boatPage, setBoatPage] = useState(1);
  const analyticsRequestRef = useRef(0);
  const [translationJobs, setTranslationJobs] = useState<Record<string, TranslationJob>>({});
  const [translationConfigured, setTranslationConfigured] = useState(false);
  const loadTranslationJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/translations/auto", { credentials: "same-origin", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; configured?: boolean; jobs?: TranslationJob[] } | null;
      if (!res.ok || !json?.ok) return;
      setTranslationConfigured(json.configured === true);
      setTranslationJobs(Object.fromEntries((json.jobs ?? []).map((job) => [job.boatDocumentId, job])));
    } catch {
      // The status is informational; the card keeps working without it.
    }
  }, []);
  useEffect(() => {
    void loadTranslationJobs();
  }, [loadTranslationJobs]);
  const previewCompleteness = useMemo<AdminMarketplacePreviewCompleteness>(() => ({
    bookingRequests: collectionComplete(collectionCompleteness, "bookingRequests"),
    payments: collectionComplete(collectionCompleteness, "payments"),
  }), [collectionCompleteness]);
  const view = useMemo(
    () => buildAdminMarketplaceControlCenter(logicalBoats, bookingRequests, payments, {
      period,
      missingMarinaLabel: ui.missingMarina,
      previewCompleteness,
    }),
    [bookingRequests, logicalBoats, payments, period, previewCompleteness, ui.missingMarina],
  );
  const marinaOptions = useMemo(
    () => Array.from(new Set(view.boatRows.map((row) => row.marinaName ?? ui.missingMarina))).sort(),
    [ui.missingMarina, view.boatRows],
  );
  const filteredGroups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return view.marinaGroups
      .map((group) => ({
        ...group,
        boats: group.boats.filter((row) => {
          const primary = row.boat.locales[strapiLocaleFromLang(lang)] ?? row.boat.primary;
          const haystack = [
            row.documentId,
            primary.title,
            row.marinaName,
            primary.moderation_status,
            primary.state,
          ].map(asText).join(" ").toLowerCase();
          const matchesSearch = needle ? haystack.includes(needle) : true;
          const matchesMarina = marina === "all" || (row.marinaName ?? ui.missingMarina) === marina;
          const matchesState = state === "all" || row.systemHealth === state || row.bookingHealth === state;
          return matchesSearch && matchesMarina && matchesState;
        }),
      }))
      .filter((group) => group.boats.length > 0);
  }, [lang, marina, search, state, ui.missingMarina, view.marinaGroups]);
  const filteredBoatCount = useMemo(
    () => filteredGroups.reduce((count, group) => count + group.boats.length, 0),
    [filteredGroups],
  );
  const boatPageCount = Math.max(1, Math.ceil(filteredBoatCount / LOGICAL_BOAT_PAGE_SIZE));
  const visibleGroups = useMemo(
    () => paginateMarinaGroups(filteredGroups, boatPage, LOGICAL_BOAT_PAGE_SIZE),
    [boatPage, filteredGroups],
  );
  const pageStatus = `${ui.page} ${Math.min(boatPage, boatPageCount)} ${ui.of} ${boatPageCount} · ${filteredBoatCount} ${ui.total}`;
  const analyticsBoats = useMemo(() => {
    const byDocument = new Map<string, ServerAnalyticsBoat>();
    for (const boat of serverAnalytics?.boats ?? []) {
      if (boat.documentId) byDocument.set(boat.documentId, boat);
    }
    return byDocument;
  }, [serverAnalytics?.boats]);
  const canonicalSummary = serverAnalytics?.summary;
  const canonicalFinancial = serverAnalytics?.financialByCurrency;
  const bookingPreviewComplete = view.previewCompleteness.bookingRequests;
  const paymentPreviewComplete = view.previewCompleteness.payments;
  const financialPreviewComplete = bookingPreviewComplete && paymentPreviewComplete;
  const metric = (
    serverValue: number | undefined,
    previewValue: number,
    previewAvailable: boolean,
    label: string,
    className?: string,
  ) => (
    <span className={`metric-card ${className ?? ""}`.trim()}>
      <b>{serverValue ?? (previewAvailable ? previewValue : "—")}</b>
      <span className="metric-label">{label}</span>
      {serverValue === undefined && !previewAvailable ? <small>{ui.previewUnavailable}</small> : null}
    </span>
  );
  const aggregateFinancial = {
    paid: canonicalFinancial
      ? serverAmountLines(canonicalFinancial, "paidCustomerTotalMajor") || missing[lang]
      : financialPreviewComplete
        ? amountLines(view.financialByCurrency, "bookingPaid") || missing[lang]
        : ui.financialPreviewUnavailable,
    fee: canonicalFinancial
      ? serverCentsLines(canonicalFinancial, "realizedMarketplaceFeeCents") || missing[lang]
      : financialPreviewComplete
        ? amountLines(view.financialByCurrency, "marketplaceFee") || missing[lang]
        : ui.financialPreviewUnavailable,
    payout: canonicalFinancial
      ? serverAmountLines(canonicalFinancial, "ownerPayoutMajor") || missing[lang]
      : financialPreviewComplete
        ? amountLines(view.financialByCurrency, "ownerPayout") || missing[lang]
        : ui.financialPreviewUnavailable,
  };

  useEffect(() => {
    const requestId = analyticsRequestRef.current + 1;
    analyticsRequestRef.current = requestId;
    const controller = new AbortController();

    setAnalyticsLoading(true);
    setAnalyticsError(null);
    setServerAnalytics(null);
    void fetch(`/api/admin/marketplace-analytics?period=${encodeURIComponent(String(period))}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (response) => {
        const json = await response.json().catch(() => null);
        if (analyticsRequestRef.current !== requestId) return;
        if (!response.ok || !json || typeof json !== "object" || (json as ServerAnalytics).ok !== true) {
          setAnalyticsError(ui.analyticsError);
          return;
        }
        setServerAnalytics(json as ServerAnalytics);
      })
      .catch(() => {
        if (!controller.signal.aborted && analyticsRequestRef.current === requestId) {
          setAnalyticsError(ui.analyticsError);
        }
      })
      .finally(() => {
        if (analyticsRequestRef.current === requestId) setAnalyticsLoading(false);
      });

    return () => controller.abort();
  }, [analyticsReload, period, ui.analyticsError]);

  useEffect(() => {
    setBoatPage(1);
  }, [marina, search, state, view.boatRows]);

  useEffect(() => {
    setBoatPage((current) => Math.min(Math.max(1, current), boatPageCount));
  }, [boatPageCount]);

  const updateExternalRefund = useCallback(async (request: JsonRecord, status: "none" | "required" | "completed") => {
    const id = asNumber(request.id);
    if (id === null || markerPending) return;
    const key = `${id}:${status}`;
    setMarkerPending(key);
    try {
      const response = await fetch(`/api/admin/booking-requests/${encodeURIComponent(String(id))}/external-refund`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({ external_refund_status: status }),
      });
      if (response.ok) {
        await onRefresh();
        setServerAnalytics(null);
        setAnalyticsReload((current) => current + 1);
      }
    } finally {
      setMarkerPending(null);
    }
  }, [markerPending, onRefresh]);

  return (
    <section className="boat-control-center" aria-label={ui.title}>
      <div className="admin-card control-top">
        <div>
          <h2>{ui.title}</h2>
        </div>
        <div className="control-filters">
          <label>
            <span>{ui.period}</span>
            <span className="period-buttons" role="group" aria-label={ui.period}>
              {([7, 30, 90, "all"] as const).map((option) => (
                <button
                  key={String(option)}
                  type="button"
                  className={period === option ? "active" : ""}
                  onClick={() => setPeriod(option)}
                >
                  {option === "all" ? ui.allTime : option}
                </button>
              ))}
            </span>
          </label>
          <label>
            <span>{ui.search}</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label>
            <span>{ui.marina}</span>
            <select value={marina} onChange={(event) => setMarina(event.target.value)}>
              <option value="all">{ui.all}</option>
              {marinaOptions.map((option) => <option value={option} key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            <span>{ui.state}</span>
            <select value={state} onChange={(event) => setState(event.target.value)}>
              <option value="all">{ui.all}</option>
              {(["green", "yellow", "red", "blue", "gray"] as const).map((option) => (
                <option value={option} key={option}>{stateFilterLabels[lang][option]}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="metric-strip">
          <span className="metric-card"><b>{view.boatRows.length}</b><span className="metric-label">{ui.logicalBoats}</span></span>
          {metric(canonicalSummary?.bookingRequests, view.counters.requests, bookingPreviewComplete, ui.requests)}
          {metric(undefined, view.counters.awaitingOwner, bookingPreviewComplete, ui.awaitingOwner, view.counters.awaitingOwner > 0 ? "external-required" : "")}
          {metric(canonicalSummary?.confirmedBookings, view.counters.confirmed, bookingPreviewComplete, ui.confirmed)}
          {metric(canonicalSummary?.paidBookings, view.counters.paid, financialPreviewComplete, ui.paid)}
          {metric(canonicalSummary?.pendingPaymentAttempts, view.counters.pendingPayment, financialPreviewComplete, ui.pendingPayment)}
          {metric(canonicalSummary?.cancellations, view.counters.cancelled, bookingPreviewComplete, ui.cancelledRefunded)}
          {metric(canonicalSummary?.failedPaymentAttempts, view.counters.paymentErrors, paymentPreviewComplete, ui.paymentErrors)}
          {metric(canonicalSummary?.paymentsNeedingReview, view.counters.paymentsNeedingReview, paymentPreviewComplete, ui.reviewPayments)}
          {metric(
            canonicalSummary?.externalRefundRequired,
            view.counters.externalRefundRequired,
            bookingPreviewComplete,
            ui.externalRefundRequired,
            (canonicalSummary?.externalRefundRequired ?? (bookingPreviewComplete ? view.counters.externalRefundRequired : 0)) > 0 ? "external-required" : "",
          )}
          {metric(canonicalSummary?.externalRefundCompleted, view.counters.externalRefundCompleted, bookingPreviewComplete, ui.externalRefundCompleted)}
        </div>
        {analyticsLoading ? <p className="admin-muted">{ui.analyticsLoading}</p> : null}
        {analyticsError ? <p className="admin-error" role="alert">{analyticsError}</p> : null}
        <div className="financial-strip">
          <span>{ui.financial}: {aggregateFinancial.paid}</span>
          <span>{ui.fee}: {aggregateFinancial.fee}</span>
          <span>{ui.payout}: {aggregateFinancial.payout}</span>
        </div>
      </div>

      <div className="legend-row" aria-label={`${ui.systemLegend}. ${ui.bookingLegend}`}>
        <div className="admin-card legend-card">
          <strong>{ui.systemLegend}</strong>
          {(["green", "yellow", "red", "gray"] as AdminMarketplaceSystemHealth[]).map((health) => healthDot(systemLabels[lang][health], health))}
        </div>
        <div className="admin-card legend-card">
          <strong>{ui.bookingLegend}</strong>
          {(["red", "yellow", "green", "blue", "gray"] as AdminMarketplaceBookingHealth[]).map((health) => healthDot(bookingLabels[lang][health], health))}
        </div>
      </div>

      <div className="boat-groups">
        {filteredGroups.length ? (
          <nav className="boat-pagination" aria-label={ui.pagination}>
            <span aria-live="polite">{pageStatus}</span>
            <button
              type="button"
              aria-label={`${ui.previous}: ${pageStatus}`}
              disabled={boatPage <= 1}
              onClick={() => setBoatPage((current) => Math.max(1, current - 1))}
            >
              {ui.previous}
            </button>
            <button
              type="button"
              aria-label={`${ui.next}: ${pageStatus}`}
              disabled={boatPage >= boatPageCount}
              onClick={() => setBoatPage((current) => Math.min(boatPageCount, current + 1))}
            >
              {ui.next}
            </button>
          </nav>
        ) : null}
        {visibleGroups.map((group) => (
          <section className="marina-group" key={group.label} aria-label={group.label}>
            <h3>{group.label}</h3>
            <div className="boat-table" role="table" aria-label={group.label}>
              <div className="boat-table-head" role="row">
                <span>{ui.boat}</span>
                <span>{ui.marina}</span>
                <span>{ui.moderation}</span>
                <span>{ui.locales}</span>
                <span>{ui.routes}</span>
                <span>{ui.systemLegend}</span>
                <span>{ui.bookingLegend}</span>
              </div>
              {group.boats.map((row) => {
                const boat = row.boat;
                const primary = boat.locales[strapiLocaleFromLang(lang)] ?? boat.primary;
                const photos = mediaList(primary);
                const contact = ownerContact(boat, owners);
                const message = boatMessages[boat.documentId];
                const summaryTitle = display(primary.title, lang);
                const serverBoatSummary = analyticsBoats.get(row.documentId)?.summary;
                const rowBookingPreviewComplete = row.previewCompleteness.bookingRequests;
                const rowPaymentPreviewComplete = row.previewCompleteness.payments;
                const rowFinancialPreviewComplete = rowBookingPreviewComplete && rowPaymentPreviewComplete;
                const rowPreviewNotice = !rowBookingPreviewComplete && !rowPaymentPreviewComplete
                  ? ui.previewUnavailable
                  : !rowBookingPreviewComplete
                    ? ui.bookingPreviewUnavailable
                    : !rowPaymentPreviewComplete
                      ? ui.paymentPreviewUnavailable
                      : "";
                const bookingHealthLabel = rowFinancialPreviewComplete
                  ? bookingLabels[lang][row.bookingHealth]
                  : ui.previewUnavailable;
                const counters = {
                  ...row.counters,
                  requests: serverBoatSummary?.bookingRequests ?? row.counters.requests,
                  confirmed: serverBoatSummary?.confirmedBookings ?? row.counters.confirmed,
                  paid: serverBoatSummary?.paidBookings ?? row.counters.paid,
                  pendingPayment: serverBoatSummary?.pendingPaymentAttempts ?? row.counters.pendingPayment,
                  cancelled: serverBoatSummary?.cancellations ?? row.counters.cancelled,
                  paymentErrors: serverBoatSummary?.failedPaymentAttempts ?? row.counters.paymentErrors,
                  paymentsNeedingReview: serverBoatSummary?.paymentsNeedingReview ?? row.counters.paymentsNeedingReview,
                  externalRefundRequired: serverBoatSummary?.externalRefundRequired ?? row.counters.externalRefundRequired,
                  externalRefundCompleted: serverBoatSummary?.externalRefundCompleted ?? row.counters.externalRefundCompleted,
                };
                const job = translationJobs[boat.documentId] ?? null;
                const translationIssues = translationProblemLines(job, lang, (routeDocumentId) => {
                  const route = boat.routes.find((item) => item.documentId === routeDocumentId);
                  return route ? asText(route.primary.title) || null : null;
                });
                const issues = [...row.dataQualityIssues, ...translationIssues];
                const nextStep = boatNextStep(
                  {
                    moderationStatus: asText(primary.moderation_status ?? primary.state),
                    published: boat.rows.some((item) => Boolean(asText(item.publishedAt ?? item.published_at))),
                    issues,
                  },
                  lang === "ru" || lang === "me" ? lang : "en"
                );
                return (
                  <details className="boat-line" key={boat.documentId} open={initiallyOpen(row)}>
                    <summary aria-label={`${summaryTitle}. ${systemLabels[lang][row.systemHealth]}. ${bookingHealthLabel}`}>
                      <span className="boat-title">{summaryTitle}</span>
                      <span>{display(row.marinaName, lang)}</span>
                      <span className="status-badge">{moderationStatusLabel(primary.moderation_status ?? primary.state, lang)}</span>
                      <span>{REQUIRED_ADMIN_LOCALES.map((locale) => `${localeLabel(locale)} ${boat.locales[locale] ? "✓" : "—"}`).join(" · ")}</span>
                      <span>{routesCountText(boat.routes.length, lang)}</span>
                      {healthDot(systemLabels[lang][row.systemHealth], row.systemHealth)}
                      {healthDot(bookingHealthLabel, row.bookingHealth)}
                    </summary>
                    <div className="boat-detail">
                      <p className={`next-step ${nextStep.tone}`}>{nextStep.text}</p>
                      {rowPreviewNotice ? <p className="admin-warning" role="status">{rowPreviewNotice}</p> : null}

                      {photos.length ? (
                        <div className="media-strip" aria-label={ui.photos}>
                          {photos.slice(0, 6).map((url) => <img key={url} src={url} alt="" />)}
                        </div>
                      ) : <p className="admin-muted">{ui.photos}: {missing[lang]}</p>}

                      <dl className="admin-fields compact">
                        <div>
                          <dt>{ui.characteristics}</dt>
                          <dd>
                            {vesselTypeLabel(primary.vesselType ?? primary.boat_type, lang)}
                            {" · "}
                            {asNumber(primary.capacity) !== null ? `${asNumber(primary.capacity)} ${guestsWord[lang]}` : missing[lang]}
                            {asNumber(primary.year) !== null ? ` · ${asNumber(primary.year)}` : ""}
                          </dd>
                        </div>
                        <div><dt>{ui.marina}</dt><dd>{display(row.marinaName, lang)}</dd></div>
                        <div><dt>{ui.bookings}</dt><dd>{rowBookingPreviewComplete ? counters.requests : "—"}</dd></div>
                        <div><dt>{ui.paidAmount}</dt><dd>{rowFinancialPreviewComplete ? amountLines(row.financialByCurrency, "bookingPaid") || missing[lang] : "—"}</dd></div>
                        <div><dt>{ui.fee}</dt><dd>{rowFinancialPreviewComplete ? amountLines(row.financialByCurrency, "marketplaceFee") || missing[lang] : "—"}</dd></div>
                        <div><dt>{ui.payout}</dt><dd>{rowFinancialPreviewComplete ? amountLines(row.financialByCurrency, "ownerPayout") || missing[lang] : "—"}</dd></div>
                      </dl>

                      <section>
                        <h4>{ui.blockers}</h4>
                        {issues.length ? (
                          <ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
                        ) : (
                          <p className="admin-success">{noBlockers[lang]}</p>
                        )}
                      </section>

                      <section className="locale-grid" aria-label={ui.locales}>
                        {REQUIRED_ADMIN_LOCALES.map((locale) => (
                          <div className="locale-row" key={locale}>
                            <span>{localeLabel(locale)}</span>
                            <strong>{localeStatus(boat.locales[locale], lang)}</strong>
                          </div>
                        ))}
                      </section>

                      <section>
                        <h4>{ui.linkedRoutes}</h4>
                        {boat.routes.length ? (
                          <div className="route-stack">
                            {boat.routes.map((route) => {
                              const routePrimary = route.locales[strapiLocaleFromLang(lang)] ?? route.primary;
                              const routePhotos = routeMediaList(routePrimary);
                              return (
                                <article className="route-review" key={route.documentId}>
                                  <div className="admin-row">
                                    <div>
                                      <strong>{display(routePrimary.title, lang)}</strong>
                                      <p>{display(routePrimary.short_description ?? routePrimary.full_description, lang)}</p>
                                    </div>
                                    <span className="status-badge">{route.ready ? routeReady[lang] : routeNotReady[lang]}</span>
                                  </div>
                                  {routePhotos.length ? (
                                    <div className="media-strip small" aria-label={ui.photos}>
                                      {routePhotos.slice(0, 4).map((url) => <img key={url} src={url} alt="" />)}
                                    </div>
                                  ) : null}
                                </article>
                              );
                            })}
                          </div>
                        ) : <p className="admin-muted">{missing[lang]}</p>}
                      </section>

                      <section>
                        <h4>{ui.payments}</h4>
                        <dl className="admin-fields compact">
                          <div><dt>{ui.requests}</dt><dd>{rowBookingPreviewComplete ? counters.requests : "—"}</dd></div>
                          <div className={rowBookingPreviewComplete && counters.awaitingOwner > 0 ? "external-required" : ""}><dt>{ui.awaitingOwner}</dt><dd>{rowBookingPreviewComplete ? counters.awaitingOwner : "—"}</dd></div>
                          <div><dt>{ui.confirmed}</dt><dd>{rowBookingPreviewComplete ? counters.confirmed : "—"}</dd></div>
                          <div><dt>{ui.paid}</dt><dd>{rowFinancialPreviewComplete ? counters.paid : "—"}</dd></div>
                          <div><dt>{ui.pendingPayment}</dt><dd>{rowFinancialPreviewComplete ? counters.pendingPayment : "—"}</dd></div>
                          <div><dt>{ui.cancelledRefunded}</dt><dd>{rowBookingPreviewComplete ? counters.cancelled : "—"}</dd></div>
                          <div><dt>{ui.paymentErrors}</dt><dd>{rowPaymentPreviewComplete ? counters.paymentErrors : "—"}</dd></div>
                          <div><dt>{ui.reviewPayments}</dt><dd>{rowPaymentPreviewComplete ? counters.paymentsNeedingReview : "—"}</dd></div>
                          <div className={rowBookingPreviewComplete && counters.externalRefundRequired > 0 ? "external-required" : ""}><dt>{ui.externalRefundRequired}</dt><dd>{rowBookingPreviewComplete ? counters.externalRefundRequired : "—"}</dd></div>
                          <div><dt>{ui.externalRefundCompleted}</dt><dd>{rowBookingPreviewComplete ? counters.externalRefundCompleted : "—"}</dd></div>
                        </dl>
                        {!rowPaymentPreviewComplete ? (
                          <p className="admin-warning" role="status">{ui.paymentPreviewUnavailable}</p>
                        ) : row.relatedPayments.length ? (
                          <ul className="payment-record-list" aria-label={ui.paymentRecords}>
                            {row.relatedPayments.map((payment, index) => {
                              const dateField = paymentDateField(payment, ui);
                              return (
                                <li key={paymentRecordKey(payment, index)}>
                                  <dl className="payment-record-fields">
                                    <div><dt>{ui.provider}</dt><dd>{display(paymentProvider(payment), lang)}</dd></div>
                                    <div><dt>{ui.providerTransaction}</dt><dd>{display(paymentProviderTransactionId(payment), lang)}</dd></div>
                                    <div><dt>{ui.paymentStatus}</dt><dd>{paymentStatusText(paymentStatus(payment), lang)}</dd></div>
                                    <div><dt>{ui.amount}</dt><dd>{display(paymentAmountMajor(payment), lang)}</dd></div>
                                    <div><dt>{ui.currency}</dt><dd>{display(payment.currency, lang)}</dd></div>
                                    <div><dt>{dateField.label}</dt><dd>{display(dateField.value, lang)}</dd></div>
                                  </dl>
                                  {paymentReviewRequired(payment) ? <span className="payment-review">{ui.needsReview}</span> : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : <p className="admin-muted">{missing[lang]}</p>}
                      </section>

                      <section>
                        <h4>{ui.latestRequests}</h4>
                        {!rowBookingPreviewComplete ? (
                          <p className="admin-warning" role="status">{ui.bookingPreviewUnavailable}</p>
                        ) : row.recentBookingRequests.length ? (
                          <ul>
                            {row.recentBookingRequests.map((request) => (
                              <li key={String(request.id ?? request.public_token)}>
                                <strong>{bookingReference(String(request.public_token ?? "")) || `#${String(request.id ?? "—")}`}</strong>
                                {" · "}{bookingStatusLabel(lang, String(request.status ?? ""))}
                                {" · "}{display(request.experience_title, lang)}
                                {" · "}{ownerDateTimeText(String(request.created_at ?? request.createdAt ?? ""), lang)}
                                {" · "}{adminMoney(asNumber(request.customer_total_amount), asText(request.currency) || "EUR")}
                                {refundRelevant(request) ? (
                                <div className={`external-marker ${externalRefundStatus(request)}`}>
                                  <span>
                                    {externalRefundStatus(request) === "required"
                                      ? ui.externalRefundRequired
                                      : externalRefundStatus(request) === "completed"
                                        ? ui.externalRefundCompleted
                                        : ui.externalRefundNone}
                                  </span>
                                  <div>
                                    {(["none", "required", "completed"] as const).map((status) => (
                                      <button
                                        type="button"
                                        key={status}
                                        disabled={markerPending !== null || externalRefundStatus(request) === status}
                                        onClick={() => void updateExternalRefund(request, status)}
                                      >
                                        {status === "none"
                                          ? ui.externalRefundNone
                                          : status === "required"
                                            ? ui.externalRefundRequired
                                            : ui.externalRefundCompleted}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : <p className="admin-muted">{missing[lang]}</p>}
                      </section>

                      <section>
                        <h4>{ui.owner}</h4>
                        <dl className="admin-fields compact">
                          <div><dt>{ui.owner}</dt><dd>{display(contact.name, lang)}</dd></div>
                          <div><dt>{ui.email}</dt><dd>{display(contact.email, lang)}</dd></div>
                          <div><dt>{ui.phone}</dt><dd>{display(contact.phone, lang)}</dd></div>
                          <div><dt>{ui.whatsapp}</dt><dd>{display(contact.whatsapp, lang)}</dd></div>
                          <div><dt>{ui.viber}</dt><dd>{display(contact.viber, lang)}</dd></div>
                          <div><dt>{ui.ownerStatus}</dt><dd><span className="status-badge">{ownerStatusLabel(contact.status, lang)}</span></dd></div>
                        </dl>
                      </section>

                      <AdminAutoTranslation
                        lang={lang}
                        documentId={boat.documentId}
                        job={translationJobs[boat.documentId] ?? null}
                        configured={translationConfigured}
                        defaultSource={resolveLogicalBoatSourceLocale(boat, strapiLocaleFromLang(lang))}
                        routeTitle={(routeDocumentId) => {
                          const route = boat.routes.find((item) => item.documentId === routeDocumentId);
                          return route ? asText(route.primary.title) || null : null;
                        }}
                        onDone={async () => {
                          await loadTranslationJobs();
                          await onRefresh();
                        }}
                      />

                      {message ? <p className={message.includes("published") || message.includes("готов") ? "admin-success" : "admin-warning"} role="status">{message}</p> : null}

                      <div className="boat-action-row">
                        <button
                          type="button"
                          aria-label={`${ui.translateReview}: ${summaryTitle}`}
                          onClick={() => void onTranslateAndReview(boat)}
                          disabled={Boolean(pendingBoatAction)}
                        >
                          {pendingBoatAction === `translate:${boat.documentId}` ? ui.loading : ui.translateReview}
                        </button>
                        <button
                          type="button"
                          aria-label={`${ui.publish}: ${summaryTitle}`}
                          onClick={() => void onPublish(boat)}
                          disabled={Boolean(pendingBoatAction) || !boat.ready}
                        >
                          {pendingBoatAction === `publish:${boat.documentId}` ? ui.loading : ui.publish}
                        </button>
                        <a href={`/${lang}/admin/translations/preview?boatDocumentId=${encodeURIComponent(boat.documentId)}`}>
                          {ui.fullEditor}
                        </a>
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          </section>
        ))}
        {!filteredGroups.length ? <p className="admin-muted">{ui.empty}</p> : null}
      </div>

      <details className="advanced-area">
        <summary>{ui.technical}</summary>
        <p className="admin-muted">{ui.technicalNote}</p>
        <AdminCrudManager lang={lang} entity="boat" dashboardRows={rawBoats} onRefresh={onRefresh} />
      </details>

      <style jsx>{`
        .next-step {
          margin: 0 0 12px;
          border-left: 4px solid rgba(255, 255, 255, 0.25);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.05);
          padding: 10px 12px;
          font-weight: 700;
        }
        .next-step.red {
          border-left-color: #ff6b6b;
          background: rgba(255, 107, 107, 0.1);
        }
        .next-step.yellow {
          border-left-color: #ffd27a;
          background: rgba(255, 210, 122, 0.08);
        }
        .next-step.green {
          border-left-color: #6fdc8c;
          background: rgba(111, 220, 140, 0.08);
        }
        .boat-control-center,
        .boat-groups {
          display: grid;
          gap: 12px;
        }
        .control-top {
          display: grid;
          gap: 12px;
        }
        .control-filters,
        .metric-strip,
        .financial-strip,
        .legend-row,
        .legend-card {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: end;
        }
        .boat-pagination {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          justify-content: flex-end;
        }
        .boat-pagination span {
          color: rgba(246, 243, 237, 0.72);
          margin-right: auto;
        }
        .boat-pagination button {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 9px 10px;
        }
        .boat-pagination button:disabled {
          cursor: not-allowed;
          opacity: 0.48;
        }
        .control-filters label {
          display: grid;
          gap: 4px;
          min-width: 138px;
        }
        input,
        select {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 9px 10px;
        }
        .period-buttons {
          display: inline-flex;
          flex-wrap: wrap;
          gap: 4px;
        }
        .period-buttons button {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 9px 10px;
        }
        .period-buttons button.active {
          border-color: #9fd8ff;
          background: rgba(159, 216, 255, 0.16);
        }
        .metric-strip > :global(.metric-card),
        .financial-strip > span {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 8px;
          padding: 8px 10px;
        }
        .metric-strip b {
          display: block;
          font-size: 20px;
          line-height: 1;
        }
        .metric-strip small {
          display: block;
          color: rgba(246, 243, 237, 0.72);
          font-size: 11px;
          margin-top: 4px;
        }
        .metric-strip {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 10px;
          align-items: stretch;
        }
        .metric-strip > :global(.metric-card) {
          display: grid;
          align-content: start;
          gap: 5px;
          min-width: 0;
          min-height: 82px;
          line-height: 1.2;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.035);
          padding: 12px;
        }
        .metric-strip > :global(.metric-card) b {
          font-size: 24px;
        }
        .metric-label {
          color: rgba(246, 243, 237, 0.86);
          font-size: 12px;
          font-weight: 700;
        }
        .financial-strip {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          align-items: stretch;
        }
        .financial-strip span {
          white-space: normal;
          min-width: 0;
        }
        .status-badge {
          display: inline-flex;
          width: fit-content;
          max-width: 100%;
          align-items: center;
          border: 1px solid rgba(159, 216, 255, 0.28);
          border-radius: 999px;
          background: rgba(159, 216, 255, 0.1);
          padding: 4px 8px;
          font-size: 12px;
          font-weight: 750;
          line-height: 1.2;
          white-space: normal;
        }
        .external-required {
          border-color: rgba(255, 123, 114, 0.75) !important;
          color: #ffb4ae;
        }
        .external-marker {
          display: grid;
          gap: 6px;
          margin-top: 6px;
        }
        .external-marker > div {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .external-marker.required {
          color: #ffb4ae;
        }
        .external-marker.completed {
          color: #72d18a;
        }
        .legend-row {
          align-items: stretch;
        }
        .legend-card {
          flex: 1 1 320px;
        }
        .health-dot {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          white-space: nowrap;
        }
        .health-dot > span {
          width: 11px;
          height: 11px;
          border-radius: 999px;
          background: #aeb4bd;
          flex: 0 0 auto;
        }
        .health-dot.green > span { background: #72d18a; }
        .health-dot.yellow > span { background: #ffd166; }
        .health-dot.red > span { background: #ff7b72; }
        .health-dot.blue > span { background: #9fd8ff; }
        .marina-group h3 {
          margin: 4px 0;
        }
        .boat-table {
          display: grid;
          gap: 6px;
          overflow-x: auto;
          padding-bottom: 4px;
          scrollbar-width: thin;
        }
        .boat-table-head,
        .boat-line summary {
          display: grid;
          grid-template-columns:
            minmax(190px, 1.5fr)
            minmax(110px, 0.8fr)
            minmax(145px, 0.95fr)
            minmax(210px, 1.3fr)
            72px
            minmax(145px, 1fr)
            minmax(180px, 1.1fr);
          gap: 10px;
          align-items: center;
          min-width: 1080px;
        }
        .boat-table-head {
          color: rgba(246, 243, 237, 0.62);
          font-size: 12px;
          padding: 0 12px;
        }
        .boat-line {
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 8px;
          background: rgba(14, 18, 24, 0.92);
        }
        .boat-line summary {
          cursor: pointer;
          list-style: none;
          padding: 11px 12px;
        }
        .boat-line summary::-webkit-details-marker {
          display: none;
        }
        .boat-title {
          font-weight: 800;
        }
        .boat-detail {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          border-top: 1px solid rgba(255, 255, 255, 0.1);
          padding: 14px;
        }
        .boat-detail > .admin-warning,
        .boat-detail > .media-strip,
        .boat-detail > .boat-action-row {
          grid-column: 1 / -1;
        }
        .boat-detail > section,
        .boat-detail > .admin-fields.compact {
          min-width: 0;
          border: 1px solid rgba(255, 255, 255, 0.09);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.025);
          padding: 12px;
        }
        .boat-detail .admin-fields.compact {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 10px;
          margin: 0;
        }
        .boat-detail .admin-fields.compact > div {
          min-width: 0;
        }
        .boat-detail .admin-fields.compact dt {
          color: rgba(246, 243, 237, 0.58);
          font-size: 11px;
        }
        .boat-detail .admin-fields.compact dd {
          margin: 3px 0 0;
          overflow-wrap: anywhere;
        }
        .media-strip {
          display: grid;
          grid-template-columns: repeat(auto-fill, 132px);
          gap: 8px;
          justify-content: start;
          align-items: start;
        }
        .media-strip.small {
          grid-template-columns: repeat(auto-fill, 80px);
          gap: 6px;
        }
        .media-strip img {
          width: 132px;
          height: 96px;
          object-fit: cover;
          border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .media-strip.small img {
          width: 80px;
          height: 60px;
          border-radius: 6px;
        }
        .locale-grid,
        .route-stack,
        .boat-action-row {
          display: grid;
          gap: 8px;
        }
        .payment-record-list {
          display: grid;
          gap: 6px;
          list-style: none;
          margin: 8px 0 0;
          padding: 0;
        }
        .payment-record-list > li {
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 8px;
          display: grid;
          gap: 6px;
          padding: 8px;
        }
        .payment-record-fields {
          display: grid;
          gap: 6px 10px;
          grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
          margin: 0;
        }
        .payment-record-fields div {
          min-width: 0;
        }
        .payment-record-fields dt {
          color: rgba(246, 243, 237, 0.62);
          font-size: 11px;
        }
        .payment-record-fields dd {
          margin: 0;
          overflow-wrap: anywhere;
        }
        .payment-review {
          color: #ffd166;
          font-size: 12px;
          font-weight: 800;
        }
        .locale-row,
        .route-review {
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 8px;
          padding: 9px;
        }
        .locale-row { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 10px; align-items: center; }
        .locale-row strong { min-width: 0; overflow-wrap: anywhere; }
        .route-review { display: grid; gap: 8px; }
        .route-review p { margin-bottom: 0; color: rgba(246, 243, 237, 0.72); font-size: 13px; }
        .boat-action-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          padding-top: 4px;
        }
        .boat-action-row button,
        .boat-action-row a {
          min-height: 38px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 9px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          font-weight: 750;
          line-height: 1.2;
          padding: 9px 13px;
          text-decoration: none;
        }
        .boat-action-row button:hover:not(:disabled),
        .boat-action-row a:hover {
          background: rgba(159, 216, 255, 0.14);
          border-color: rgba(159, 216, 255, 0.42);
        }
        .boat-action-row button:disabled {
          cursor: not-allowed;
          opacity: 0.42;
        }
        .advanced-area {
          margin-top: 6px;
          border: 1px solid rgba(255, 209, 102, 0.22);
          border-radius: 12px;
          background: rgba(255, 209, 102, 0.035);
          padding: 10px 12px;
        }
        .advanced-area > summary {
          cursor: pointer;
          font-weight: 800;
          color: #ffd166;
        }
        .advanced-area[open] > summary {
          margin-bottom: 10px;
        }
        h4,
        p,
        ul {
          margin-top: 0;
        }
        @media (max-width: 1100px) {
          .boat-table-head {
            display: none;
          }
          .boat-line summary {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            min-width: 0;
          }
          .boat-title {
            grid-column: 1 / -1;
          }
          .boat-detail {
            grid-template-columns: 1fr;
          }
          .boat-detail > .admin-warning,
          .boat-detail > .media-strip,
          .boat-detail > .boat-action-row {
            grid-column: auto;
          }
          .financial-strip {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 640px) {
          .boat-line summary,
          .boat-action-row {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  );
}
