// Guest reviews (stage E, 25.12.2026): texts and small pure helpers for the review page, the boat page,
// the catalogue, the owner's cabinet and the admin. Network calls live in the routes and pages.
import type { Lang } from "@/i18n";

export type PublicReview = {
  id: number;
  rating: number;
  body: string;
  guest_name: string | null;
  created_at: string;
  owner_reply: string | null;
  owner_replied_at: string | null;
  trip_month: string | null;
};

export type BoatReviewsPayload = { average: number | null; count: number; reviews: PublicReview[] };

export type OwnerReview = PublicReview & { hidden: boolean; boat_document_id: string; boat_title: string | null };

export type AdminReview = OwnerReview & {
  hidden_reason: string | null;
  booking_request_id: number;
  public_token: string | null;
};

export type InviteState = "open" | "reviewed" | "too_early" | "too_late" | "not_eligible";

export type InviteView = {
  state: InviteState;
  boat_title: string | null;
  boat_slug?: string | null;
  trip_start_utc: string | null;
  trip_end_utc: string | null;
  guest_name: string | null;
  review: { rating: number; body: string } | null;
};

export const REVIEW_TOKEN = /^\d{1,10}\.[A-Za-z0-9_-]{32}$/;
export const REVIEW_BODY_MAX = 2000;
export const REPLY_MAX = 1000;

const LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-GB", me: "sr-Latn-ME" };

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function reviewsCountText(count: number, lang: Lang): string {
  if (lang === "ru") return `${count} ${plural(count, "отзыв", "отзыва", "отзывов")}`;
  if (lang === "me") return `${count} ${plural(count, "recenzija", "recenzije", "recenzija")}`;
  return `${count} ${count === 1 ? "review" : "reviews"}`;
}

// "★ 4.7 (12)" for catalogue cards; nothing until a boat has a visible review.
export function ratingBadge(average: unknown, count: unknown): string | null {
  const n = Number(count);
  const avg = Number(average);
  if (!Number.isInteger(n) || n <= 0 || !Number.isFinite(avg) || avg < 1 || avg > 5) return null;
  return `★ ${avg.toFixed(1)} (${n})`;
}

export function stars(rating: number): string {
  const r = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(r) + "☆".repeat(5 - r);
}

export function tripMonthText(month: string | null, lang: Lang): string | null {
  const m = month ? /^(\d{4})-(\d{2})$/.exec(month) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return new Intl.DateTimeFormat(LOCALE[lang], { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

export function dateText(iso: string | null, lang: Lang): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Podgorica",
  }).format(d);
}

const COPY = {
  ru: {
    sectionTitle: "Отзывы гостей",
    noReviews: "Отзывов пока нет. Оставить отзыв может только гость, который уже совершил поездку на этой лодке.",
    trip: "Поездка",
    ownerReply: "Ответ владельца",
    guest: "Гость",
    pageTitle: "Отзыв о поездке",
    boat: "Лодка",
    when: "Дата",
    yourRating: "Ваша оценка",
    ratingLabels: ["", "Плохо", "Так себе", "Нормально", "Хорошо", "Отлично"],
    yourText: "Расскажите, как всё прошло (необязательно)",
    placeholder: "Капитан, лодка, маршрут, что понравилось и что можно улучшить",
    privacy: "Отзыв появится на странице лодки сразу. Покажем только ваше имя, без фамилии и контактов.",
    send: "Опубликовать отзыв",
    sending: "Публикуем…",
    chooseRating: "Выберите оценку от 1 до 5 звёзд.",
    thanks: "Спасибо! Ваш отзыв опубликован.",
    seeBoat: "Посмотреть страницу лодки",
    reviewed: "Вы уже оставили отзыв об этой поездке. Спасибо!",
    tooEarly: "Отзыв можно оставить после окончания поездки.",
    tooLate: "Срок для отзыва (60 дней после поездки) уже прошёл.",
    notEligible: "Отзыв можно оставить только о состоявшейся оплаченной поездке.",
    invalid: "Ссылка недействительна. Проверьте, что она скопирована из письма целиком.",
    failed: "Не получилось отправить отзыв. Попробуйте ещё раз через минуту.",
    left: (n: number) => `Осталось символов: ${n}`,
  },
  en: {
    sectionTitle: "Guest reviews",
    noReviews: "No reviews yet. Only guests who have taken a trip on this boat can leave a review.",
    trip: "Trip",
    ownerReply: "Owner's reply",
    guest: "Guest",
    pageTitle: "Review your trip",
    boat: "Boat",
    when: "Date",
    yourRating: "Your rating",
    ratingLabels: ["", "Poor", "Fair", "Good", "Very good", "Excellent"],
    yourText: "Tell us how it went (optional)",
    placeholder: "The captain, the boat, the route, what you liked and what could be better",
    privacy: "The review appears on the boat page at once. Only your first name is shown, never your surname or contacts.",
    send: "Publish review",
    sending: "Publishing…",
    chooseRating: "Choose a rating from 1 to 5 stars.",
    thanks: "Thank you! Your review is published.",
    seeBoat: "Open the boat page",
    reviewed: "You have already reviewed this trip. Thank you!",
    tooEarly: "You can leave a review once the trip is over.",
    tooLate: "The time for a review (60 days after the trip) has passed.",
    notEligible: "Reviews can only be left for a paid trip that took place.",
    invalid: "This link is not valid. Please check that it was copied from the e-mail in full.",
    failed: "The review could not be sent. Please try again in a minute.",
    left: (n: number) => `Characters left: ${n}`,
  },
  me: {
    sectionTitle: "Recenzije gostiju",
    noReviews: "Još nema recenzija. Recenziju može ostaviti samo gost koji je već imao vožnju na ovom plovilu.",
    trip: "Vožnja",
    ownerReply: "Odgovor vlasnika",
    guest: "Gost",
    pageTitle: "Recenzija vožnje",
    boat: "Plovilo",
    when: "Datum",
    yourRating: "Vaša ocjena",
    ratingLabels: ["", "Loše", "Osrednje", "Dobro", "Vrlo dobro", "Odlično"],
    yourText: "Recite kako je prošlo (nije obavezno)",
    placeholder: "Kapetan, plovilo, ruta, šta vam se dopalo i šta može bolje",
    privacy: "Recenzija se odmah pojavljuje na stranici plovila. Prikazujemo samo vaše ime, bez prezimena i kontakata.",
    send: "Objavi recenziju",
    sending: "Objavljujemo…",
    chooseRating: "Izaberite ocjenu od 1 do 5 zvjezdica.",
    thanks: "Hvala! Vaša recenzija je objavljena.",
    seeBoat: "Otvori stranicu plovila",
    reviewed: "Već ste ostavili recenziju za ovu vožnju. Hvala!",
    tooEarly: "Recenziju možete ostaviti kada se vožnja završi.",
    tooLate: "Rok za recenziju (60 dana nakon vožnje) je istekao.",
    notEligible: "Recenzija se može ostaviti samo za plaćenu vožnju koja se održala.",
    invalid: "Link nije važeći. Provjerite da je kopiran iz mejla u cjelini.",
    failed: "Recenzija nije poslata. Pokušajte ponovo za minut.",
    left: (n: number) => `Preostalo znakova: ${n}`,
  },
} as const;

export function reviewCopy(lang: Lang) {
  return COPY[lang];
}

export function inviteStateText(state: InviteState, lang: Lang): string | null {
  const c = COPY[lang];
  if (state === "reviewed") return c.reviewed;
  if (state === "too_early") return c.tooEarly;
  if (state === "too_late") return c.tooLate;
  if (state === "not_eligible") return c.notEligible;
  return null;
}

export function reviewErrorText(code: unknown, lang: Lang): string {
  const c = COPY[lang];
  switch (code) {
    case "rating_required":
      return c.chooseRating;
    case "already_reviewed":
      return c.reviewed;
    case "review_too_early":
      return c.tooEarly;
    case "review_too_late":
      return c.tooLate;
    case "review_not_eligible":
      return c.notEligible;
    case "review_link_invalid":
      return c.invalid;
    default:
      return c.failed;
  }
}

// ---- Owner cabinet ----

const OWNER_COPY = {
  ru: {
    title: "Отзывы гостей",
    hint: "Гость пишет отзыв после поездки по ссылке из письма. Вы можете ответить на каждый отзыв один раз — ответ увидят все на странице лодки. Изменить его потом нельзя.",
    empty: "Отзывов пока нет. После каждой поездки гость получит письмо с просьбой оценить её.",
    reply: "Ответить",
    replyPlaceholder: "Спасибо за отзыв! …",
    send: "Опубликовать ответ",
    sending: "Публикуем…",
    cancel: "Отмена",
    yourReply: "Ваш ответ",
    hidden: "Скрыт администратором — на сайте не показывается",
    errors: {
      reply_required: "Напишите ответ (хотя бы пару слов).",
      already_replied: "На этот отзыв вы уже ответили.",
      review_not_found: "Отзыв не найден. Обновите страницу.",
      default: "Не получилось. Попробуйте ещё раз через минуту.",
    },
  },
  en: {
    title: "Guest reviews",
    hint: "Guests review a trip after it ends, from a link in an e-mail. You can reply to each review once; everyone sees the reply on the boat page. It cannot be changed later.",
    empty: "No reviews yet. After every trip the guest gets an e-mail asking to rate it.",
    reply: "Reply",
    replyPlaceholder: "Thank you for the review! …",
    send: "Publish reply",
    sending: "Publishing…",
    cancel: "Cancel",
    yourReply: "Your reply",
    hidden: "Hidden by the administrator — not shown on the site",
    errors: {
      reply_required: "Please write a reply (at least a few words).",
      already_replied: "You have already replied to this review.",
      review_not_found: "Review not found. Please refresh the page.",
      default: "Something went wrong. Please try again in a minute.",
    },
  },
  me: {
    title: "Recenzije gostiju",
    hint: "Gost piše recenziju nakon vožnje preko linka iz mejla. Na svaku recenziju možete odgovoriti jednom — odgovor svi vide na stranici plovila. Kasnije se ne može mijenjati.",
    empty: "Još nema recenzija. Nakon svake vožnje gost dobija mejl da je ocijeni.",
    reply: "Odgovori",
    replyPlaceholder: "Hvala na recenziji! …",
    send: "Objavi odgovor",
    sending: "Objavljujemo…",
    cancel: "Otkaži",
    yourReply: "Vaš odgovor",
    hidden: "Sakrio administrator — ne prikazuje se na sajtu",
    errors: {
      reply_required: "Napišite odgovor (bar par riječi).",
      already_replied: "Na ovu recenziju ste već odgovorili.",
      review_not_found: "Recenzija nije pronađena. Osvježite stranicu.",
      default: "Nije uspjelo. Pokušajte ponovo za minut.",
    },
  },
} as const;

export function ownerReviewCopy(lang: Lang) {
  return OWNER_COPY[lang];
}

export function ownerReplyErrorText(code: unknown, lang: Lang): string {
  const e = OWNER_COPY[lang].errors as Record<string, string>;
  return (typeof code === "string" && e[code]) || e.default;
}

// ---- Admin (Russian, English and Montenegrin like the rest of the cockpit) ----

const ADMIN_COPY = {
  ru: {
    title: "Отзывы гостей",
    hint: "Отзывы публикуются сразу. Скрывайте только нарушения: оскорбления, личные данные, реклама, отзыв не о поездке. Скрытый отзыв не виден на сайте и не входит в средний рейтинг; его можно вернуть.",
    empty: "Отзывов пока нет.",
    all: "Все",
    visible: "На сайте",
    hiddenTab: "Скрытые",
    hide: "Скрыть",
    show: "Вернуть на сайт",
    reason: "Причина (видна только в Журнале)",
    confirmHide: "Скрыть отзыв",
    cancel: "Отмена",
    hiddenBadge: "Скрыт",
    reasonLabel: "Причина",
    request: "Заявка",
    ownerReply: "Ответ владельца",
    noText: "Без текста — только оценка",
    refresh: "Обновить",
    errors: {
      reason_required: "Напишите причину (хотя бы 3 символа).",
      already_hidden_or_missing: "Отзыв уже скрыт. Обновите список.",
      already_shown_or_missing: "Отзыв уже на сайте. Обновите список.",
      missing_moderation_permission: "Нет права на модерацию.",
      default: "Не получилось. Попробуйте ещё раз.",
    },
  },
  en: {
    title: "Guest reviews",
    hint: "Reviews are published at once. Hide only violations: insults, personal data, advertising, a review not about the trip. A hidden review is not shown on the site and not counted in the average; it can be restored.",
    empty: "No reviews yet.",
    all: "All",
    visible: "On the site",
    hiddenTab: "Hidden",
    hide: "Hide",
    show: "Show on the site",
    reason: "Reason (only in the Log)",
    confirmHide: "Hide review",
    cancel: "Cancel",
    hiddenBadge: "Hidden",
    reasonLabel: "Reason",
    request: "Request",
    ownerReply: "Owner's reply",
    noText: "No text — rating only",
    refresh: "Refresh",
    errors: {
      reason_required: "Please give a reason (at least 3 characters).",
      already_hidden_or_missing: "The review is already hidden. Refresh the list.",
      already_shown_or_missing: "The review is already on the site. Refresh the list.",
      missing_moderation_permission: "No moderation permission.",
      default: "Something went wrong. Please try again.",
    },
  },
  me: {
    title: "Recenzije gostiju",
    hint: "Recenzije se objavljuju odmah. Sakrijte samo prekršaje: uvrede, lične podatke, reklame, recenziju koja nije o vožnji. Sakrivena recenzija se ne vidi na sajtu i ne ulazi u prosjek; može se vratiti.",
    empty: "Još nema recenzija.",
    all: "Sve",
    visible: "Na sajtu",
    hiddenTab: "Sakrivene",
    hide: "Sakrij",
    show: "Vrati na sajt",
    reason: "Razlog (vidi se samo u Dnevniku)",
    confirmHide: "Sakrij recenziju",
    cancel: "Otkaži",
    hiddenBadge: "Sakrivena",
    reasonLabel: "Razlog",
    request: "Zahtjev",
    ownerReply: "Odgovor vlasnika",
    noText: "Bez teksta — samo ocjena",
    refresh: "Osvježi",
    errors: {
      reason_required: "Napišite razlog (bar 3 znaka).",
      already_hidden_or_missing: "Recenzija je već sakrivena. Osvježite listu.",
      already_shown_or_missing: "Recenzija je već na sajtu. Osvježite listu.",
      missing_moderation_permission: "Nema prava na moderaciju.",
      default: "Nije uspjelo. Pokušajte ponovo.",
    },
  },
} as const;

export function adminReviewCopy(lang: Lang) {
  return ADMIN_COPY[lang];
}

export function adminReviewErrorText(code: unknown, lang: Lang): string {
  const e = ADMIN_COPY[lang].errors as Record<string, string>;
  return (typeof code === "string" && e[code]) || e.default;
}

export type AdminReviewFilter = "all" | "visible" | "hidden";

export function filterAdminReviews<T extends { hidden: boolean }>(reviews: T[], filter: AdminReviewFilter): T[] {
  if (filter === "visible") return reviews.filter((r) => !r.hidden);
  if (filter === "hidden") return reviews.filter((r) => r.hidden);
  return reviews;
}
