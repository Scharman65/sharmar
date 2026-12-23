// Pre-trip confirmation page (D6): texts and what each person may still do. Pure, no network.
import type { Lang } from "@/i18n";

export type TripRole = "owner" | "guest";
export type TripAction = "confirm" | "problem" | "cancel";

export type TripView = {
  role: TripRole;
  reference: string;
  boat_title: string;
  location_name: string | null;
  trip_start_utc: string;
  trip_end_utc: string;
  status: "upcoming" | "started" | "cancelled" | "inactive";
  owner_response: string | null;
  guest_response: string | null;
  fee_amount: number | null;
  currency: string;
  lang: string;
};

export const TRIP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
export const TRIP_NOTE_MAX = 1000;

export function isTripView(value: unknown): value is TripView {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    (v.role === "owner" || v.role === "guest") &&
    typeof v.reference === "string" &&
    typeof v.trip_start_utc === "string" &&
    typeof v.status === "string"
  );
}

// The buttons a person sees. "Confirmed" may still change to "problem"/"cancel"; those two are final.
export function tripActions(view: TripView): TripAction[] {
  if (view.status !== "upcoming") return [];
  if (view.role === "owner") {
    if (view.owner_response === "problem") return [];
    return view.owner_response === "confirmed" ? ["problem"] : ["confirm", "problem"];
  }
  if (view.guest_response === "cancelled") return [];
  return view.guest_response === "confirmed" ? ["cancel"] : ["confirm", "cancel"];
}

const TEXTS = {
  ru: {
    titleOwner: "Подтверждение выхода",
    titleGuest: "Ваша поездка",
    boat: "Лодка",
    when: "Когда",
    where: "Место",
    ref: "Номер брони",
    ownerConfirm: "Да, выходим",
    ownerProblem: "Есть проблема",
    guestConfirm: "Буду",
    guestCancel: "Не смогу",
    notePlaceholder: "Коротко опишите проблему (например: поломка, погода)",
    sendProblem: "Отправить администратору",
    back: "Назад",
    cancelWarning: (fee: string | null) =>
      fee ? `Комиссия ${fee} не возвращается. Отменить поездку?` : "Комиссия Sharmar не возвращается. Отменить поездку?",
    cancelYes: "Да, отменить поездку",
    working: "Отправляем...",
    ownerConfirmed: "Спасибо! Вы подтвердили выход. Если что-то изменится, нажмите «Есть проблема».",
    ownerProblemSent: "Сообщение отправлено администратору Sharmar. Мы свяжемся с вами. Бронь пока не отменена.",
    guestConfirmed: "Спасибо! Ждём вас. Если планы изменятся, вы можете отменить поездку здесь.",
    guestCancelled: "Поездка отменена. Владелец и Sharmar получили уведомление.",
    started: "Поездка уже началась или прошла. Ответить по этой ссылке больше нельзя.",
    inactive: "Эта бронь больше не активна.",
    notFound: "Ссылка не найдена или устарела.",
    unavailable: "Не удалось загрузить данные. Обновите страницу чуть позже.",
    errors: {
      problem_note_required: "Напишите, в чём проблема.",
      answer_already_final: "Ответ уже отправлен и не может быть изменён.",
      booking_not_active: "Эта бронь больше не активна.",
      trip_already_started: "Поездка уже началась. Ответить больше нельзя.",
      trip_not_found: "Ссылка не найдена или устарела.",
      fallback: "Не удалось отправить ответ. Попробуйте ещё раз.",
    } as Record<string, string>,
  },
  me: {
    titleOwner: "Potvrda polaska",
    titleGuest: "Vaša vožnja",
    boat: "Plovilo",
    when: "Kada",
    where: "Mjesto",
    ref: "Broj rezervacije",
    ownerConfirm: "Da, polazimo",
    ownerProblem: "Postoji problem",
    guestConfirm: "Dolazim",
    guestCancel: "Ne mogu",
    notePlaceholder: "Ukratko opišite problem (npr. kvar, vrijeme)",
    sendProblem: "Pošalji administratoru",
    back: "Nazad",
    cancelWarning: (fee: string | null) =>
      fee ? `Naknada ${fee} se ne vraća. Otkazati vožnju?` : "Sharmar naknada se ne vraća. Otkazati vožnju?",
    cancelYes: "Da, otkaži vožnju",
    working: "Šaljemo...",
    ownerConfirmed: "Hvala! Potvrdili ste polazak. Ako se nešto promijeni, pritisnite „Postoji problem“.",
    ownerProblemSent: "Poruka je poslata administratoru Sharmar. Javićemo vam se. Rezervacija za sada nije otkazana.",
    guestConfirmed: "Hvala! Čekamo vas. Ako se planovi promijene, vožnju možete otkazati ovdje.",
    guestCancelled: "Vožnja je otkazana. Vlasnik i Sharmar su obaviješteni.",
    started: "Vožnja je već počela ili je prošla. Preko ovog linka više nije moguće odgovoriti.",
    inactive: "Ova rezervacija više nije aktivna.",
    notFound: "Link nije pronađen ili je istekao.",
    unavailable: "Podaci nisu učitani. Osvježite stranicu malo kasnije.",
    errors: {
      problem_note_required: "Napišite u čemu je problem.",
      answer_already_final: "Odgovor je već poslat i ne može se promijeniti.",
      booking_not_active: "Ova rezervacija više nije aktivna.",
      trip_already_started: "Vožnja je već počela. Odgovor više nije moguć.",
      trip_not_found: "Link nije pronađen ili je istekao.",
      fallback: "Odgovor nije poslat. Pokušajte ponovo.",
    } as Record<string, string>,
  },
  en: {
    titleOwner: "Trip confirmation",
    titleGuest: "Your trip",
    boat: "Boat",
    when: "When",
    where: "Place",
    ref: "Booking number",
    ownerConfirm: "Yes, the trip goes ahead",
    ownerProblem: "There is a problem",
    guestConfirm: "I'm coming",
    guestCancel: "I can't come",
    notePlaceholder: "Briefly describe the problem (e.g. breakdown, weather)",
    sendProblem: "Send to the administrator",
    back: "Back",
    cancelWarning: (fee: string | null) =>
      fee ? `The ${fee} fee is not refunded. Cancel the trip?` : "The Sharmar fee is not refunded. Cancel the trip?",
    cancelYes: "Yes, cancel the trip",
    working: "Sending...",
    ownerConfirmed: "Thank you! You confirmed the trip. If anything changes, press “There is a problem”.",
    ownerProblemSent: "Your message was sent to the Sharmar administrator. We will contact you. The booking is not cancelled yet.",
    guestConfirmed: "Thank you! See you soon. If your plans change, you can cancel the trip here.",
    guestCancelled: "The trip is cancelled. The owner and Sharmar have been notified.",
    started: "The trip has already started or ended. This link can no longer be used to answer.",
    inactive: "This booking is no longer active.",
    notFound: "The link was not found or has expired.",
    unavailable: "Could not load the trip. Please refresh the page a little later.",
    errors: {
      problem_note_required: "Please describe the problem.",
      answer_already_final: "Your answer has already been sent and cannot be changed.",
      booking_not_active: "This booking is no longer active.",
      trip_already_started: "The trip has already started. Answers are closed.",
      trip_not_found: "The link was not found or has expired.",
      fallback: "Could not send your answer. Please try again.",
    } as Record<string, string>,
  },
};

export type TripTexts = (typeof TEXTS)["en"];

export function tripTexts(lang: Lang | string): TripTexts {
  return lang === "ru" ? TEXTS.ru : lang === "me" ? TEXTS.me : TEXTS.en;
}

export function tripErrorText(lang: Lang | string, code: unknown): string {
  const t = tripTexts(lang);
  return (typeof code === "string" && t.errors[code]) || t.errors.fallback;
}

// The line shown above (or instead of) the buttons.
export function tripStateText(view: TripView, lang: Lang | string): string | null {
  const t = tripTexts(lang);
  if (view.status === "cancelled") return view.role === "guest" && view.guest_response === "cancelled" ? t.guestCancelled : t.inactive;
  if (view.status === "inactive") return t.inactive;
  if (view.role === "owner" && view.owner_response === "problem") return t.ownerProblemSent;
  if (view.status === "started") return t.started;
  if (view.role === "owner" && view.owner_response === "confirmed") return t.ownerConfirmed;
  if (view.role === "guest" && view.guest_response === "confirmed") return t.guestConfirmed;
  return null;
}

const TRIP_TIME_ZONE = "Europe/Podgorica";
const TRIP_LOCALE: Record<string, string> = { en: "en-GB", ru: "ru-RU", me: "sr-Latn-ME" };
const TRIP_ZONE_LABEL: Record<string, string> = { en: "Montenegro time", ru: "время Черногории", me: "crnogorsko vrijeme" };

// Same wording as the reminder e-mails: "четверг, 24 декабря 2026 г., 10:00–16:00 (время Черногории)".
export function tripWhenText(startIso: string, endIso: string, lang: Lang | string): string {
  const l = lang === "ru" || lang === "me" ? lang : "en";
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return "";
  const day = new Intl.DateTimeFormat(TRIP_LOCALE[l], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TRIP_TIME_ZONE,
  }).format(start);
  const time = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TRIP_TIME_ZONE }).format(d);
  return `${day}, ${time(start)}–${time(end)} (${TRIP_ZONE_LABEL[l]})`;
}

export function tripFeeText(view: TripView): string | null {
  return typeof view.fee_amount === "number" && Number.isFinite(view.fee_amount) && view.fee_amount > 0
    ? `${view.fee_amount} ${view.currency || "EUR"}`
    : null;
}
