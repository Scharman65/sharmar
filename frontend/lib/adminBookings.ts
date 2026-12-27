// Admin "Requests and bookings": shared types, labels and formatting (decisions 23.12.2026).
// The CMS decides what needs attention and what the admin may do; the site only shows it.

export type AdminBookingsLang = "ru" | "en" | "me";

export type AdminBookingFilter = "attention" | "awaiting_owner" | "awaiting_payment" | "confirmed" | "closed" | "other" | "all";
export const ADMIN_BOOKING_FILTERS: AdminBookingFilter[] = [
  "attention",
  "awaiting_owner",
  "awaiting_payment",
  "confirmed",
  "closed",
  "other",
  "all",
];

export type AttentionReason =
  | "owner_not_opened"
  | "owner_deadline_soon"
  | "owner_problem"
  | "paid_conflict"
  | "message_failed"
  | "refund_required"
  | "refund_bank_waiting"
  | "refund_bank_expired"
  | "refund_bank_transfer";

export type AdminBookingRow = {
  id: number;
  reference: string;
  status: string;
  group: string;
  bookingMode: string | null;
  boatTitle: string | null;
  routeTitle: string | null;
  tripStart: string | null;
  tripEnd: string | null;
  createdAt: string | null;
  viewedAt: string | null;
  ownerResponseDueAt: string | null;
  paymentDueAt: string | null;
  slotStatus: string | null;
  guest: { name: string | null; email: string | null; phone: string | null; language: string };
  owner: { name: string | null; email: string | null; phone: string | null; whatsapp: string | null; language: string };
  money: { ownerAmount: number | null; fee: number | null; total: number | null; currency: string };
  externalRefundStatus: string;
  cancellationReason: string | null;
  tripConfirmation: { ownerResponse: string | null; ownerProblemNote: string | null; guestResponse: string | null };
  failedMessages: number;
  lastAdminContactAt: string | null;
  attention: AttentionReason[];
};

export type AdminBookingDetail = AdminBookingRow & {
  events: Array<{ at: string | null; from: string | null; to: string; actor: string; reason: string | null; details: unknown }>;
  messages: Array<{ kind: string; status: string; attempts: number; createdAt: string | null; sentAt: string | null }>;
  contact: { whatsappUrl: string | null; viberUrl: string | null; phone: string | null; email: string | null; text: string | null };
  actions: {
    cancel: boolean;
    extendDeadline: boolean;
    contactedOwner: boolean;
    refundChoiceRequired: boolean;
    // Fee refund to a bank account (27.12.2026); older CMS answers have none of these.
    requestIban?: boolean;
    revealIban?: boolean;
    markIbanPaid?: boolean;
  };
  refundBank?: RefundBankSummary | null;
};

export type RefundBankSummary = {
  status: "requested" | "expired" | "submitted" | "paid" | "cancelled";
  createdAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  ibanLast4: string | null;
  revealedCount: number;
  dataErased: boolean;
};

export type AdminBookingsList = {
  ok: true;
  filter: AdminBookingFilter;
  now: string;
  items: AdminBookingRow[];
  total: number;
  counts: Record<AdminBookingFilter, number>;
};

type L = Record<AdminBookingsLang, string>;

export const FILTER_LABELS: Record<AdminBookingFilter, L> = {
  attention: { ru: "Требуют внимания", en: "Need attention", me: "Traže pažnju" },
  awaiting_owner: { ru: "Ждут владельца", en: "Awaiting owner", me: "Čekaju vlasnika" },
  awaiting_payment: { ru: "Ждут оплаты", en: "Awaiting payment", me: "Čekaju plaćanje" },
  confirmed: { ru: "Подтверждены", en: "Confirmed", me: "Potvrđene" },
  closed: { ru: "Закрыты", en: "Closed", me: "Zatvorene" },
  other: { ru: "Старые статусы", en: "Old statuses", me: "Stari statusi" },
  all: { ru: "Все", en: "All", me: "Sve" },
};

export const ATTENTION_LABELS: Record<AttentionReason, L> = {
  owner_not_opened: { ru: "Владелец не открыл заявку", en: "Owner has not opened the request", me: "Vlasnik nije otvorio zahtjev" },
  owner_deadline_soon: { ru: "Срок ответа владельца < 6 ч", en: "Owner deadline < 6 h", me: "Rok vlasnika < 6 h" },
  owner_problem: { ru: "Владелец сообщил о проблеме", en: "Owner reported a problem", me: "Vlasnik je prijavio problem" },
  paid_conflict: { ru: "Оплачено, но время занято", en: "Paid, but the time is taken", me: "Plaćeno, termin zauzet" },
  message_failed: { ru: "Письмо или push не дошли", en: "E-mail or push failed", me: "Mejl ili push nije stigao" },
  refund_required: { ru: "Верните сбор гостю в Dodo", en: "Refund the fee in Dodo", me: "Vratite naknadu gostu u Dodo" },
  refund_bank_waiting: { ru: "Ждём IBAN от гостя", en: "Waiting for the guest's IBAN", me: "Čekamo IBAN od gosta" },
  refund_bank_expired: { ru: "Ссылка для IBAN истекла — запросите снова", en: "The IBAN link expired — ask again", me: "Veza za IBAN je istekla — zatražite ponovo" },
  refund_bank_transfer: { ru: "Переведите сбор на IBAN гостя", en: "Transfer the fee to the guest's IBAN", me: "Uplatite naknadu na IBAN gosta" },
};

const EVENT_REASONS: Record<string, L> = {
  request_created: { ru: "Заявка создана", en: "Request created", me: "Zahtjev kreiran" },
  owner_approved: { ru: "Владелец одобрил", en: "Owner approved", me: "Vlasnik odobrio" },
  owner_declined: { ru: "Владелец отклонил", en: "Owner declined", me: "Vlasnik odbio" },
  owner_response_deadline: { ru: "Владелец не ответил вовремя", en: "Owner did not answer in time", me: "Vlasnik nije odgovorio na vrijeme" },
  payment_deadline: { ru: "Срок оплаты истёк", en: "Payment time expired", me: "Rok za plaćanje istekao" },
  owner_reported_pre_trip_problem: { ru: "Владелец сообщил о проблеме", en: "Owner reported a problem", me: "Vlasnik prijavio problem" },
  guest_cancelled_pre_trip: { ru: "Гость отменил поездку", en: "Guest cancelled the trip", me: "Gost otkazao vožnju" },
  admin_contacted_owner: { ru: "Админ связался с владельцем", en: "Admin contacted the owner", me: "Admin kontaktirao vlasnika" },
  admin_extended_owner_deadline: { ru: "Админ продлил срок ответа", en: "Admin extended the owner deadline", me: "Admin produžio rok vlasnika" },
  admin_cancelled: { ru: "Админ отменил заявку", en: "Admin cancelled the request", me: "Admin otkazao zahtjev" },
  admin_cancelled_after_payment: { ru: "Админ отменил оплаченную бронь", en: "Admin cancelled a paid booking", me: "Admin otkazao plaćenu rezervaciju" },
  // Dodo events (fee payments and refunds).
  dodo_payment_succeeded: { ru: "Сбор оплачен (Dodo)", en: "Fee paid (Dodo)", me: "Naknada plaćena (Dodo)" },
  dodo_payment_succeeded_late: { ru: "Сбор оплачен после срока (Dodo)", en: "Fee paid after the deadline (Dodo)", me: "Naknada plaćena nakon roka (Dodo)" },
  dodo_paid_conflict: { ru: "Оплачено, но время занято (Dodo)", en: "Paid, but the time is taken (Dodo)", me: "Plaćeno, termin zauzet (Dodo)" },
  dodo_payment_request_not_open: { ru: "Оплата пришла к закрытой заявке (Dodo)", en: "Payment for a closed request (Dodo)", me: "Plaćanje za zatvoren zahtjev (Dodo)" },
  dodo_payment_double_payment: { ru: "Двойная оплата — проверьте (Dodo)", en: "Double payment — check it (Dodo)", me: "Dvostruko plaćanje — provjerite (Dodo)" },
  dodo_payment_amount_mismatch: { ru: "Сумма оплаты не совпала — проверьте (Dodo)", en: "Amount mismatch — check it (Dodo)", me: "Iznos se ne poklapa — provjerite (Dodo)" },
  dodo_refund_succeeded: { ru: "Сбор возвращён гостю (Dodo)", en: "Fee refunded to the guest (Dodo)", me: "Naknada vraćena gostu (Dodo)" },
  dodo_refund_failed: { ru: "Возврат сбора не прошёл (Dodo)", en: "Fee refund failed (Dodo)", me: "Povrat naknade nije uspio (Dodo)" },
  // Fee refund to a bank account (27.12.2026).
  admin_requested_refund_bank: { ru: "Админ запросил IBAN у гостя", en: "Admin asked the guest for the IBAN", me: "Admin zatražio IBAN od gosta" },
  guest_submitted_refund_bank: { ru: "Гость указал счёт для возврата", en: "Guest gave the refund account", me: "Gost unio račun za povrat" },
  admin_revealed_refund_bank: { ru: "Админ открыл IBAN", en: "Admin showed the IBAN", me: "Admin prikazao IBAN" },
  admin_refund_bank_paid: { ru: "Сбор переведён на счёт гостя", en: "Fee transferred to the guest's account", me: "Naknada uplaćena na račun gosta" },
};

// Disputes come as dodo_dispute_<what>: one label with the Dodo word after it.
const DISPUTE_PREFIX: L = { ru: "Спор по оплате (Dodo)", en: "Payment dispute (Dodo)", me: "Spor oko plaćanja (Dodo)" };

const ACTORS: Record<string, L> = {
  system: { ru: "система", en: "system", me: "sistem" },
  client: { ru: "гость", en: "guest", me: "gost" },
  owner: { ru: "владелец", en: "owner", me: "vlasnik" },
  admin: { ru: "админ", en: "admin", me: "admin" },
  payment_provider: { ru: "платёжная система", en: "payment provider", me: "platni sistem" },
};

const MESSAGE_KINDS: Record<string, L> = {
  owner_request: { ru: "Владельцу: подтвердите выход", en: "Owner: confirm the trip", me: "Vlasniku: potvrdite polazak" },
  guest_request: { ru: "Гостю: ждём вас", en: "Guest: see you soon", me: "Gostu: čekamo vas" },
  admin_owner_problem: { ru: "Админу: проблема у владельца", en: "Admin: owner problem", me: "Adminu: problem vlasnika" },
  admin_owner_silence: { ru: "Админу: владелец молчит", en: "Admin: owner silent", me: "Adminu: vlasnik ćuti" },
  admin_guest_cancelled: { ru: "Админу: гость отменил", en: "Admin: guest cancelled", me: "Adminu: gost otkazao" },
  owner_guest_cancelled: { ru: "Владельцу: гость отменил", en: "Owner: guest cancelled", me: "Vlasniku: gost otkazao" },
  admin_owner_not_opened: { ru: "Админу: владелец не открыл", en: "Admin: owner has not opened", me: "Adminu: vlasnik nije otvorio" },
  owner_push_new_request: { ru: "Push владельцу: новая заявка", en: "Push to owner: new request", me: "Push vlasniku: novi zahtjev" },
  owner_push_trip: { ru: "Push владельцу: подтвердите выход", en: "Push to owner: confirm the trip", me: "Push vlasniku: potvrdite polazak" },
  owner_push_guest_cancelled: { ru: "Push владельцу: гость отменил", en: "Push to owner: guest cancelled", me: "Push vlasniku: gost otkazao" },
  guest_admin_cancelled: { ru: "Гостю: отменено администратором", en: "Guest: cancelled by admin", me: "Gostu: otkazao admin" },
  owner_admin_cancelled: { ru: "Владельцу: отменено администратором", en: "Owner: cancelled by admin", me: "Vlasniku: otkazao admin" },
  owner_push_admin_cancelled: { ru: "Push владельцу: отменено администратором", en: "Push to owner: cancelled by admin", me: "Push vlasniku: otkazao admin" },
  guest_owner_expired: { ru: "Гостю: владелец не ответил", en: "Guest: owner did not answer", me: "Gostu: vlasnik nije odgovorio" },
  guest_payment_expired: { ru: "Гостю: срок оплаты истёк", en: "Guest: payment time expired", me: "Gostu: rok za plaćanje istekao" },
  guest_review_invite: { ru: "Гостю: оставьте отзыв", en: "Guest: leave a review", me: "Gostu: ostavite recenziju" },
  guest_booking_paid: { ru: "Гостю: бронь подтверждена", en: "Guest: booking confirmed", me: "Gostu: rezervacija potvrđena" },
  owner_booking_paid: { ru: "Владельцу: новая оплаченная бронь", en: "Owner: new paid booking", me: "Vlasniku: nova plaćena rezervacija" },
  owner_push_booking_paid: { ru: "Push владельцу: оплаченная бронь", en: "Push to owner: paid booking", me: "Push vlasniku: plaćena rezervacija" },
  guest_paid_conflict: { ru: "Гостю: время занято, сбор вернём", en: "Guest: time taken, fee will be refunded", me: "Gostu: termin zauzet, naknada se vraća" },
  admin_paid_conflict: { ru: "Админу: оплачено, но время занято", en: "Admin: paid, but the time is taken", me: "Adminu: plaćeno, termin zauzet" },
  admin_payment_review: { ru: "Админу: проверьте оплату", en: "Admin: check the payment", me: "Adminu: provjerite plaćanje" },
  admin_payment_dispute: { ru: "Админу: спор по оплате", en: "Admin: payment dispute", me: "Adminu: spor oko plaćanja" },
  owner_calendar_conflict: { ru: "Владельцу: накладка с календарём", en: "Owner: calendar clash", me: "Vlasniku: preklapanje sa kalendarom" },
  admin_calendar_conflict: { ru: "Админу: накладка с календарём", en: "Admin: calendar clash", me: "Adminu: preklapanje sa kalendarom" },
  guest_refund_bank_request: { ru: "Гостю: ссылка для IBAN", en: "Guest: IBAN link", me: "Gostu: veza za IBAN" },
  admin_refund_bank_submitted: { ru: "Админу: гость указал счёт", en: "Admin: guest gave the account", me: "Adminu: gost unio račun" },
  guest_refund_bank_paid: { ru: "Гостю: сбор переведён на счёт", en: "Guest: fee transferred", me: "Gostu: naknada uplaćena" },
};

const MESSAGE_STATUSES: Record<string, L> = {
  pending: { ru: "в очереди", en: "queued", me: "u redu" },
  sent: { ru: "отправлено", en: "sent", me: "poslato" },
  no_address: { ru: "нет адреса", en: "no address", me: "nema adrese" },
  skipped: { ru: "не нужно", en: "not needed", me: "nije potrebno" },
  failed: { ru: "не дошло", en: "failed", me: "nije stiglo" },
};

const pick = (table: Record<string, L>, key: string | null | undefined, lang: AdminBookingsLang) =>
  key && table[key] ? table[key][lang] : key || "—";

export const eventReasonLabel = (reason: string | null, lang: AdminBookingsLang) => {
  if (reason && !EVENT_REASONS[reason] && reason.startsWith("dodo_dispute_")) {
    return `${DISPUTE_PREFIX[lang]}: ${reason.slice("dodo_dispute_".length)}`;
  }
  return pick(EVENT_REASONS, reason, lang);
};
export const actorLabel = (actor: string, lang: AdminBookingsLang) => pick(ACTORS, actor, lang);
export const messageKindLabel = (kind: string, lang: AdminBookingsLang) => pick(MESSAGE_KINDS, kind, lang);
export const messageStatusLabel = (status: string, lang: AdminBookingsLang) => pick(MESSAGE_STATUSES, status, lang);

const LOCALE: Record<AdminBookingsLang, string> = { ru: "ru-RU", en: "en-GB", me: "sr-Latn-ME" };
export const ADMIN_BOOKINGS_TIME_ZONE = "Europe/Podgorica";

// "30 дек. 2026 г., 10:00" in Montenegro time; "—" for nothing.
export function adminDateTime(value: string | null | undefined, lang: AdminBookingsLang): string {
  const ms = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: ADMIN_BOOKINGS_TIME_ZONE,
  }).format(new Date(ms));
}

// "30 дек. 2026 г., 10:00–16:00"
export function adminTripRange(start: string | null, end: string | null, lang: AdminBookingsLang): string {
  if (!start) return "—";
  const from = adminDateTime(start, lang);
  const endMs = end ? Date.parse(end) : NaN;
  if (!Number.isFinite(endMs)) return from;
  const to = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: ADMIN_BOOKINGS_TIME_ZONE,
  }).format(new Date(endMs));
  return `${from}–${to}`;
}

// "через 5 ч 20 мин" / "просрочено"
export function timeLeft(value: string | null, nowIso: string, lang: AdminBookingsLang): string {
  const due = value ? Date.parse(value) : NaN;
  const now = Date.parse(nowIso);
  if (!Number.isFinite(due) || !Number.isFinite(now)) return "";
  const diff = due - now;
  if (diff <= 0) return lang === "ru" ? "срок прошёл" : lang === "me" ? "rok je prošao" : "overdue";
  const totalMin = Math.round(diff / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const hu = lang === "ru" ? "ч" : "h";
  const mu = lang === "ru" ? "мин" : "min";
  const parts = [h ? `${h} ${hu}` : "", m || !h ? `${m} ${mu}` : ""].filter(Boolean).join(" ");
  return lang === "ru" ? `через ${parts}` : lang === "me" ? `za ${parts}` : `in ${parts}`;
}

// "550 EUR"; "—" when unknown (never "Нет данных EUR").
export function adminMoney(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  return `${amount} ${currency || "EUR"}`;
}

export type AdminActionInput =
  | { action: "cancel"; reason: string; refund_needed?: boolean }
  | { action: "extend_deadline"; reason: string; hours: 6 | 12 | 24 }
  | { action: "contacted_owner"; reason: string };

// The same rules as the CMS, checked before sending so the admin sees the problem at once.
export function validateAdminAction(input: AdminActionInput, refundChoiceRequired: boolean): string | null {
  const reason = input.reason.trim();
  if (reason.length < 3) return "reason_required";
  if (reason.length > 500) return "reason_too_long";
  if (input.action === "cancel" && refundChoiceRequired && typeof input.refund_needed !== "boolean") return "refund_choice_required";
  if (input.action === "extend_deadline" && ![6, 12, 24].includes(input.hours)) return "invalid_hours";
  return null;
}

const ERRORS: Record<string, L> = {
  reason_required: { ru: "Напишите причину (не короче 3 символов).", en: "Write a reason (at least 3 characters).", me: "Napišite razlog (najmanje 3 znaka)." },
  reason_too_long: { ru: "Причина слишком длинная (до 500 символов).", en: "The reason is too long (500 characters max).", me: "Razlog je predug (do 500 znakova)." },
  refund_choice_required: { ru: "Выберите, нужен ли возврат сбора.", en: "Choose whether the fee must be refunded.", me: "Izaberite da li je potreban povrat naknade." },
  invalid_hours: { ru: "Выберите 6, 12 или 24 часа.", en: "Choose 6, 12 or 24 hours.", me: "Izaberite 6, 12 ili 24 sata." },
  booking_closed: { ru: "Заявка уже закрыта.", en: "The request is already closed.", me: "Zahtjev je već zatvoren." },
  trip_already_started: { ru: "Поездка уже началась — отменить нельзя.", en: "The trip has started — it cannot be cancelled.", me: "Vožnja je počela — ne može se otkazati." },
  deadline_not_extendable: {
    ru: "Срок продлить нельзя: заявка не ждёт владельца или до поездки меньше 6 часов.",
    en: "The deadline cannot be extended: the request is not waiting for the owner or the trip is less than 6 hours away.",
    me: "Rok se ne može produžiti: zahtjev ne čeka vlasnika ili je do vožnje manje od 6 sati.",
  },
  booking_request_not_found: { ru: "Заявка не найдена.", en: "Request not found.", me: "Zahtjev nije pronađen." },
  refund_bank_key_missing: {
    ru: "На сервере не задан ключ шифрования счетов (REFUND_BANK_KEY). Обратитесь к разработчику.",
    en: "The account encryption key (REFUND_BANK_KEY) is not set on the server. Ask the developer.",
    me: "Ključ za šifrovanje računa (REFUND_BANK_KEY) nije podešen na serveru. Obratite se programeru.",
  },
  refund_not_required: { ru: "Для этой брони возврат не отмечен как нужный.", en: "No refund is marked as needed for this booking.", me: "Za ovu rezervaciju povrat nije označen kao potreban." },
  guest_email_missing: { ru: "У гостя нет email — ссылку отправить некуда.", en: "The guest has no e-mail to send the link to.", me: "Gost nema email za slanje veze." },
  refund_bank_not_submitted: { ru: "Гость ещё не указал счёт.", en: "The guest has not given an account yet.", me: "Gost još nije unio račun." },
  refund_bank_data_unreadable: {
    ru: "Счёт не расшифровывается: ключ на сервере изменился. Запросите IBAN заново.",
    en: "The account cannot be decrypted: the server key changed. Ask for the IBAN again.",
    me: "Račun se ne može dešifrovati: ključ na serveru je promijenjen. Zatražite IBAN ponovo.",
  },
  missing_moderation_permission: {
    ru: "У этой сессии нет права на действия с заявками.",
    en: "This session may not act on requests.",
    me: "Ova sesija nema pravo na radnje sa zahtjevima.",
  },
};

export function adminBookingErrorText(code: string | null | undefined, lang: AdminBookingsLang): string {
  if (code && ERRORS[code]) return ERRORS[code][lang];
  return lang === "ru" ? "Не получилось. Обновите страницу и попробуйте ещё раз." : lang === "me" ? "Nije uspjelo. Osvježite stranicu i pokušajte ponovo." : "That did not work. Refresh the page and try again.";
}

// "1 попытка", "3 попытки", "5 попыток"; "1 attempt", "2 attempts".
export function attemptsText(n: number, lang: AdminBookingsLang): string {
  if (lang === "ru") {
    const m10 = n % 10;
    const m100 = n % 100;
    const word = m10 === 1 && m100 !== 11 ? "попытка" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "попытки" : "попыток";
    return `${n} ${word}`;
  }
  if (lang === "me") return `${n} ${n === 1 ? "pokušaj" : "pokušaja"}`;
  return `${n} ${n === 1 ? "attempt" : "attempts"}`;
}

// The journal "details" may come as a JSON object or as JSON text, depending on the database driver.
export function eventDetails(details: unknown): Record<string, unknown> {
  let value = details;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function adminReasonOf(details: unknown): string | null {
  const r = eventDetails(details).admin_reason;
  return typeof r === "string" && r.trim() ? r.trim() : null;
}
