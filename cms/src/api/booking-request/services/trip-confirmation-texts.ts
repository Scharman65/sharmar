// E-mail texts for the pre-trip confirmation (D6). Pure functions: no database, no network.
// Owner and guest get their own language; admin alerts are in Russian (the admin team's language).

export type TripLang = "en" | "ru" | "me";

export function normalizeTripLang(raw: unknown): TripLang {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (v === "ru") return "ru";
  if (v === "me" || v === "sr" || v === "sr-latn-me" || v === "cnr") return "me";
  return "en";
}

export const TRIP_TIME_ZONE = "Europe/Podgorica";

export type TripContext = {
  bookingRequestId: number;
  reference: string; // SH-XXXXXXXX
  boatTitle: string;
  locationName: string | null;
  tripStart: Date;
  tripEnd: Date;
  peopleCount: number | null;
  ownerAmount: number | null;
  feeAmount: number | null;
  currency: string;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  guestLang: TripLang;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  ownerWhatsapp: string | null;
  ownerLang: TripLang;
};

export type EmailMessage = { to: string; subject: string; text: string };

const LOCALE: Record<TripLang, string> = { en: "en-GB", ru: "ru-RU", me: "sr-Latn-ME" };

// "Friday, 15 January 2027, 10:00–16:00 (Montenegro time)"
export function tripWhen(start: Date, end: Date, lang: TripLang): string {
  const day = new Intl.DateTimeFormat(LOCALE[lang], {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TRIP_TIME_ZONE,
  }).format(start);
  const time = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TRIP_TIME_ZONE }).format(d);
  const zone = lang === "ru" ? "время Черногории" : lang === "me" ? "crnogorsko vrijeme" : "Montenegro time";
  return `${day}, ${time(start)}–${time(end)} (${zone})`;
}

// "1 400 EUR" with the same grouping in every language, like the site's e-mails and pages.
function money(amount: number | null, currency: string): string | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  const text = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(amount).replace(/\s/g, " ");
  return `${text} ${currency}`;
}

function lines(...items: Array<string | null | false | undefined>): string {
  return items.filter((x): x is string => typeof x === "string").join("\n");
}

export function tripLink(siteUrl: string, lang: TripLang, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/${lang}/trip/${encodeURIComponent(token)}`;
}

const OWNER_COPY = {
  ru: {
    subject: (c: TripContext) => `Подтвердите выход: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string | null) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    intro: "Напоминаем о поездке по оплаченной брони.",
    boat: "Лодка", when: "Дата и время", ref: "Номер брони", people: "Гостей",
    guest: "Гость", phone: "телефон", email: "email", cash: "Гость оплатит вам во время поездки",
    ask: "Пожалуйста, подтвердите выход или сообщите о проблеме по ссылке:",
    deadline: (h: number) => `Если вы не ответите за ${h} ч до выхода, с вами свяжется администратор Sharmar.`,
  },
  me: {
    subject: (c: TripContext) => `Potvrdite polazak: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string | null) => (name ? `Zdravo, ${name}!` : "Zdravo!"),
    intro: "Podsjećamo vas na plaćenu rezervaciju.",
    boat: "Plovilo", when: "Datum i vrijeme", ref: "Broj rezervacije", people: "Gostiju",
    guest: "Gost", phone: "telefon", email: "email", cash: "Gost vam plaća tokom vožnje",
    ask: "Molimo potvrdite polazak ili prijavite problem preko linka:",
    deadline: (h: number) => `Ako ne odgovorite ${h} h prije polaska, kontaktiraće vas administrator Sharmar.`,
  },
  en: {
    subject: (c: TripContext) => `Confirm the trip: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string | null) => (name ? `Hello ${name},` : "Hello,"),
    intro: "A reminder about a paid booking.",
    boat: "Boat", when: "Date and time", ref: "Booking number", people: "Guests",
    guest: "Guest", phone: "phone", email: "email", cash: "The guest pays you during the trip",
    ask: "Please confirm the trip or report a problem here:",
    deadline: (h: number) => `If you do not answer ${h} hours before departure, a Sharmar administrator will contact you.`,
  },
} as const;

export function ownerRequestEmail(c: TripContext, link: string, ownerAlertHours: number): EmailMessage | null {
  if (!c.ownerEmail) return null;
  const t = OWNER_COPY[c.ownerLang];
  const guestContacts = [c.guestName, c.guestPhone ? `${t.phone} ${c.guestPhone}` : null, c.guestEmail ? `${t.email} ${c.guestEmail}` : null]
    .filter(Boolean)
    .join(", ");
  return {
    to: c.ownerEmail,
    subject: t.subject(c),
    text: lines(
      t.hello(c.ownerName),
      "",
      t.intro,
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.ownerLang)}`,
      `${t.ref}: ${c.reference}`,
      c.peopleCount ? `${t.people}: ${c.peopleCount}` : null,
      `${t.guest}: ${guestContacts}`,
      money(c.ownerAmount, c.currency) ? `${t.cash}: ${money(c.ownerAmount, c.currency)}` : null,
      "",
      t.ask,
      link,
      "",
      t.deadline(ownerAlertHours),
      "",
      "Sharmar"
    ),
  };
}

const GUEST_COPY = {
  ru: {
    subject: (c: TripContext) => `Ждём вас: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string) => `Здравствуйте, ${name}!`,
    intro: "Ждём вас на поездку.",
    boat: "Лодка", when: "Дата и время", where: "Место", ref: "Номер брони",
    cash: "Оплатите владельцу во время поездки",
    owner: "Контакты владельца", phone: "телефон", whatsapp: "WhatsApp", email: "email",
    ask: "Пожалуйста, подтвердите, что будете, или отмените поездку по ссылке:",
    policy: (fee: string | null) =>
      fee
        ? `Если вы отменяете поездку сами, комиссия Sharmar ${fee} не возвращается.`
        : "Если вы отменяете поездку сами, комиссия Sharmar не возвращается.",
  },
  me: {
    subject: (c: TripContext) => `Čekamo vas: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string) => `Zdravo, ${name}!`,
    intro: "Čekamo vas na vožnju.",
    boat: "Plovilo", when: "Datum i vrijeme", where: "Mjesto", ref: "Broj rezervacije",
    cash: "Platite vlasniku tokom vožnje",
    owner: "Kontakt vlasnika", phone: "telefon", whatsapp: "WhatsApp", email: "email",
    ask: "Molimo potvrdite dolazak ili otkažite vožnju preko linka:",
    policy: (fee: string | null) =>
      fee
        ? `Ako sami otkažete vožnju, Sharmar naknada ${fee} se ne vraća.`
        : "Ako sami otkažete vožnju, Sharmar naknada se ne vraća.",
  },
  en: {
    subject: (c: TripContext) => `See you soon: ${c.boatTitle}, ${c.reference}`,
    hello: (name: string) => `Hello ${name},`,
    intro: "We are looking forward to your trip.",
    boat: "Boat", when: "Date and time", where: "Place", ref: "Booking number",
    cash: "Pay the owner during the trip",
    owner: "Owner contacts", phone: "phone", whatsapp: "WhatsApp", email: "email",
    ask: "Please confirm that you are coming, or cancel the trip here:",
    policy: (fee: string | null) =>
      fee
        ? `If you cancel the trip yourself, the Sharmar fee of ${fee} is not refunded.`
        : "If you cancel the trip yourself, the Sharmar fee is not refunded.",
  },
} as const;

export function guestRequestEmail(c: TripContext, link: string): EmailMessage | null {
  if (!c.guestEmail) return null;
  const t = GUEST_COPY[c.guestLang];
  const ownerContacts = [
    c.ownerName,
    c.ownerPhone ? `${t.phone} ${c.ownerPhone}` : null,
    c.ownerWhatsapp && c.ownerWhatsapp !== c.ownerPhone ? `${t.whatsapp} ${c.ownerWhatsapp}` : null,
    c.ownerEmail ? `${t.email} ${c.ownerEmail}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  return {
    to: c.guestEmail,
    subject: t.subject(c),
    text: lines(
      t.hello(c.guestName),
      "",
      t.intro,
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.guestLang)}`,
      c.locationName ? `${t.where}: ${c.locationName}` : null,
      `${t.ref}: ${c.reference}`,
      money(c.ownerAmount, c.currency) ? `${t.cash}: ${money(c.ownerAmount, c.currency)}` : null,
      ownerContacts ? `${t.owner}: ${ownerContacts}` : null,
      "",
      t.ask,
      link,
      "",
      t.policy(money(c.feeAmount, c.currency)),
      "",
      "Sharmar"
    ),
  };
}

function adminTripLines(c: TripContext): string {
  return lines(
    `Бронь: ${c.reference} (заявка id ${c.bookingRequestId})`,
    `Лодка: ${c.boatTitle}`,
    `Когда: ${tripWhen(c.tripStart, c.tripEnd, "ru")}`,
    `Владелец: ${[c.ownerName, c.ownerPhone, c.ownerWhatsapp, c.ownerEmail].filter(Boolean).join(", ") || "—"}`,
    `Гость: ${[c.guestName, c.guestPhone, c.guestEmail].filter(Boolean).join(", ") || "—"}`
  );
}

// ---- Contacting the owner by hand (free stage, decision 23.12.2026) --------------------------

// Digits for wa.me / Viber links: international format without "+". A local Montenegrin number
// (06x...) gets the country code 382.
export function messengerDigits(phone: string | null): string | null {
  if (!phone) return null;
  const raw = phone.trim();
  let d = raw.replace(/\D/g, "");
  if (!raw.startsWith("+")) {
    if (d.startsWith("00")) d = d.slice(2);
    else if (d.startsWith("0")) d = "382" + d.slice(1);
  }
  return d.length >= 8 && d.length <= 15 ? d : null;
}

function dueText(due: Date, lang: TripLang): string {
  const day = new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "long", timeZone: TRIP_TIME_ZONE }).format(due);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TRIP_TIME_ZONE }).format(due);
  return `${day}, ${time}`;
}

export type OwnerNudge = "not_opened" | "silence" | "problem";

// What the admin sends to the owner (in the owner's language), pre-filled into WhatsApp / Viber.
export function ownerNudgeText(kind: OwnerNudge, c: TripContext, opts: { due?: Date | null; siteUrl?: string } = {}): string {
  const l = c.ownerLang;
  const when = tripWhen(c.tripStart, c.tripEnd, l);
  const cabinet = opts.siteUrl ? `${opts.siteUrl.replace(/\/+$/, "")}/${l}/owner-dashboard` : "";
  const due = opts.due ? dueText(opts.due, l) : "";
  const T = {
    ru: {
      not_opened: `Здравствуйте! Это Sharmar. Новая заявка ${c.reference}: ${c.boatTitle}, ${when}. Пожалуйста, ответьте до ${due} — ссылка в письме от Sharmar или в кабинете владельца: ${cabinet}`,
      silence: `Здравствуйте! Это Sharmar. Скоро поездка по оплаченной брони ${c.reference}: ${c.boatTitle}, ${when}. Пожалуйста, подтвердите выход по ссылке из письма Sharmar «Подтвердите выход».`,
      problem: `Здравствуйте! Это Sharmar. Вы сообщили о проблеме по брони ${c.reference}: ${c.boatTitle}, ${when}. Когда вам удобно обсудить?`,
    },
    me: {
      not_opened: `Zdravo! Ovdje Sharmar. Novi zahtjev ${c.reference}: ${c.boatTitle}, ${when}. Molimo odgovorite do ${due} — link je u mejlu od Sharmar-a ili u kabinetu vlasnika: ${cabinet}`,
      silence: `Zdravo! Ovdje Sharmar. Uskoro je vožnja po plaćenoj rezervaciji ${c.reference}: ${c.boatTitle}, ${when}. Molimo potvrdite polazak preko linka iz Sharmar mejla „Potvrdite polazak“.`,
      problem: `Zdravo! Ovdje Sharmar. Prijavili ste problem za rezervaciju ${c.reference}: ${c.boatTitle}, ${when}. Kada vam odgovara da razgovaramo?`,
    },
    en: {
      not_opened: `Hello! This is Sharmar. New request ${c.reference}: ${c.boatTitle}, ${when}. Please reply by ${due} — the link is in the e-mail from Sharmar or in your owner account: ${cabinet}`,
      silence: `Hello! This is Sharmar. Your paid trip ${c.reference} is coming up: ${c.boatTitle}, ${when}. Please confirm it using the link in the Sharmar e-mail "Confirm the trip".`,
      problem: `Hello! This is Sharmar. You reported a problem with booking ${c.reference}: ${c.boatTitle}, ${when}. When is a good time to talk?`,
    },
  } as const;
  return T[l][kind];
}

// The block in admin alerts: one tap opens WhatsApp / Viber with the text ready, or calls the owner.
export function ownerContactBlock(c: TripContext, text: string): string {
  const wa = messengerDigits(c.ownerWhatsapp || c.ownerPhone);
  const viber = messengerDigits(c.ownerPhone || c.ownerWhatsapp);
  const phone = c.ownerPhone || c.ownerWhatsapp;
  return lines(
    "Связаться с владельцем:",
    wa ? `WhatsApp: https://wa.me/${wa}?text=${encodeURIComponent(text)}` : "WhatsApp: номер владельца не указан",
    viber ? `Viber: viber://chat?number=%2B${viber}&draft=${encodeURIComponent(text)}` : null,
    phone ? `Позвонить: ${phone}` : "Телефон владельца не указан — только email",
    c.ownerEmail ? `Email: ${c.ownerEmail}` : null,
    "",
    `Текст для владельца (${c.ownerLang}), если мессенджер его не подставил:`,
    text
  );
}

export function adminNotOpenedEmail(c: TripContext, to: string, due: Date, siteUrl: string): EmailMessage {
  return {
    to,
    subject: `Владелец не открыл заявку — ${c.reference}`,
    text: lines(
      `Владелец ещё не открыл новую заявку. Ответить нужно до ${dueText(due, "ru")} (время Черногории).`,
      "",
      adminTripLines(c),
      "",
      ownerContactBlock(c, ownerNudgeText("not_opened", c, { due, siteUrl })),
      "",
      "Контакты гостя владельцу до оплаты не передаём."
    ),
  };
}

export function adminProblemEmail(c: TripContext, to: string, note: string): EmailMessage {
  return {
    to,
    subject: `ТРЕВОГА: владелец сообщил о проблеме — ${c.reference}`,
    text: lines(
      "Владелец нажал «Есть проблема» перед выходом.",
      "",
      adminTripLines(c),
      "",
      `Что пишет владелец: ${note}`,
      "",
      "Бронь не отменена. Свяжитесь с владельцем; если выход невозможен — предложите гостю замену или оформите возврат комиссии по таблице возвратов.",
      "",
      ownerContactBlock(c, ownerNudgeText("problem", c))
    ),
  };
}

export function adminSilenceEmail(c: TripContext, to: string, alertHours: number): EmailMessage {
  return {
    to,
    subject: `ТРЕВОГА: владелец не подтвердил выход — ${c.reference}`,
    text: lines(
      `Владелец не подтвердил выход, а до начала меньше ${alertHours} ч.`,
      "",
      adminTripLines(c),
      "",
      "Позвоните владельцу и убедитесь, что поездка состоится.",
      "",
      ownerContactBlock(c, ownerNudgeText("silence", c))
    ),
  };
}

export function adminGuestCancelledEmail(c: TripContext, to: string): EmailMessage {
  return {
    to,
    subject: `Гость отменил поездку — ${c.reference}`,
    text: lines(
      "Гость нажал «Не смогу» и подтвердил отмену. Время лодки освобождено.",
      "",
      adminTripLines(c),
      "",
      "По таблице возвратов комиссия при отмене гостем не возвращается."
    ),
  };
}

const OWNER_CANCEL_COPY = {
  ru: {
    subject: (c: TripContext) => `Гость отменил поездку: ${c.boatTitle}, ${c.reference}`,
    body: "Гость сообщил, что не сможет приехать, и отменил поездку. Это время в календаре лодки снова свободно.",
  },
  me: {
    subject: (c: TripContext) => `Gost je otkazao vožnju: ${c.boatTitle}, ${c.reference}`,
    body: "Gost je javio da ne može doći i otkazao vožnju. Ovo vrijeme u kalendaru plovila je ponovo slobodno.",
  },
  en: {
    subject: (c: TripContext) => `The guest cancelled the trip: ${c.boatTitle}, ${c.reference}`,
    body: "The guest said they cannot come and cancelled the trip. This time is free again in the boat's calendar.",
  },
} as const;

export function ownerGuestCancelledEmail(c: TripContext): EmailMessage | null {
  if (!c.ownerEmail) return null;
  const t = OWNER_CANCEL_COPY[c.ownerLang];
  const o = OWNER_COPY[c.ownerLang];
  return {
    to: c.ownerEmail,
    subject: t.subject(c),
    text: lines(
      t.body,
      "",
      `${o.boat}: ${c.boatTitle}`,
      `${o.when}: ${tripWhen(c.tripStart, c.tripEnd, c.ownerLang)}`,
      `${o.ref}: ${c.reference}`,
      "",
      "Sharmar"
    ),
  };
}

// ---- Cancelled by the Sharmar admin (admin section, decision 23.12.2026) -----------------------
// The admin's internal reason is never sent. A paid booking only promises that support will be in touch
// about the fee: refunds are decided by the admin, not promised in the e-mail.

const ADMIN_CANCEL_COPY = {
  ru: {
    guestSubject: (c: TripContext) => `Бронирование отменено: ${c.boatTitle}, ${c.reference}`,
    guestUnpaid: "Ваша заявка отменена службой поддержки Sharmar. Вы ничего не оплачивали.",
    guestPaid: "Ваше бронирование отменено службой поддержки Sharmar. Поддержка Sharmar свяжется с вами по поводу сбора за бронирование.",
    ownerSubject: (c: TripContext) => `Заявка отменена: ${c.boatTitle}, ${c.reference}`,
    owner: "Администратор Sharmar отменил эту заявку. Отвечать на неё больше не нужно. Это время в календаре лодки снова свободно.",
    hello: (name: string | null) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    boat: "Лодка", when: "Дата и время", ref: "Номер",
  },
  me: {
    guestSubject: (c: TripContext) => `Rezervacija je otkazana: ${c.boatTitle}, ${c.reference}`,
    guestUnpaid: "Podrška Sharmar-a je otkazala vaš zahtjev. Ništa niste platili.",
    guestPaid: "Podrška Sharmar-a je otkazala vašu rezervaciju. Podrška Sharmar-a će vas kontaktirati u vezi naknade za rezervaciju.",
    ownerSubject: (c: TripContext) => `Zahtjev je otkazan: ${c.boatTitle}, ${c.reference}`,
    owner: "Administrator Sharmar-a je otkazao ovaj zahtjev. Više ne morate odgovarati. Ovo vrijeme u kalendaru plovila je ponovo slobodno.",
    hello: (name: string | null) => (name ? `Zdravo, ${name}!` : "Zdravo!"),
    boat: "Plovilo", when: "Datum i vrijeme", ref: "Broj",
  },
  en: {
    guestSubject: (c: TripContext) => `Booking cancelled: ${c.boatTitle}, ${c.reference}`,
    guestUnpaid: "Sharmar support has cancelled your request. You have not paid anything.",
    guestPaid: "Sharmar support has cancelled your booking. Sharmar support will contact you about the booking fee.",
    ownerSubject: (c: TripContext) => `Request cancelled: ${c.boatTitle}, ${c.reference}`,
    owner: "A Sharmar administrator has cancelled this request. You no longer need to answer it. This time is free again in the boat's calendar.",
    hello: (name: string | null) => (name ? `Hello ${name},` : "Hello,"),
    boat: "Boat", when: "Date and time", ref: "Number",
  },
} as const;

export function guestAdminCancelledEmail(c: TripContext, paid: boolean): EmailMessage | null {
  if (!c.guestEmail) return null;
  const t = ADMIN_CANCEL_COPY[c.guestLang];
  return {
    to: c.guestEmail,
    subject: t.guestSubject(c),
    text: lines(
      t.hello(c.guestName || null),
      "",
      paid ? t.guestPaid : t.guestUnpaid,
      "",
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.guestLang)}`,
      `${t.ref}: ${c.reference}`,
      "",
      "Sharmar"
    ),
  };
}

export function ownerAdminCancelledEmail(c: TripContext): EmailMessage | null {
  if (!c.ownerEmail) return null;
  const t = ADMIN_CANCEL_COPY[c.ownerLang];
  return {
    to: c.ownerEmail,
    subject: t.ownerSubject(c),
    text: lines(
      t.hello(c.ownerName),
      "",
      t.owner,
      "",
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.ownerLang)}`,
      `${t.ref}: ${c.reference}`,
      "",
      "Sharmar"
    ),
  };
}

// ---- A deadline passed on its own (24.12.2026, ADR-0003 §11) --------------------------------------

export function browseLink(siteUrl: string, lang: TripLang): string {
  return `${siteUrl.replace(/\/+$/, "")}/${lang}/boats`;
}

const EXPIRED_COPY = {
  ru: {
    ownerSubject: (c: TripContext) => `Владелец не ответил вовремя: ${c.boatTitle}, ${c.reference}`,
    owner: "К сожалению, владелец лодки не ответил на вашу заявку вовремя, поэтому она закрыта. Вы ничего не оплачивали.",
    paymentSubject: (c: TripContext) => `Срок оплаты истёк: ${c.boatTitle}, ${c.reference}`,
    payment: "Сбор за бронирование не был оплачен вовремя, поэтому бронь не состоялась, а время снова свободно. Деньги не списывались.",
    browse: "Выбрать другую дату или лодку",
    hello: (name: string | null) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    boat: "Лодка", when: "Дата и время", ref: "Номер",
  },
  me: {
    ownerSubject: (c: TripContext) => `Vlasnik nije odgovorio na vrijeme: ${c.boatTitle}, ${c.reference}`,
    owner: "Nažalost, vlasnik plovila nije odgovorio na vaš zahtjev na vrijeme, pa je zahtjev zatvoren. Ništa niste platili.",
    paymentSubject: (c: TripContext) => `Rok za plaćanje je istekao: ${c.boatTitle}, ${c.reference}`,
    payment: "Naknada za rezervaciju nije plaćena na vrijeme, pa rezervacija nije ostvarena i termin je ponovo slobodan. Novac nije naplaćen.",
    browse: "Izaberite drugi datum ili plovilo",
    hello: (name: string | null) => (name ? `Zdravo, ${name}!` : "Zdravo!"),
    boat: "Plovilo", when: "Datum i vrijeme", ref: "Broj",
  },
  en: {
    ownerSubject: (c: TripContext) => `The owner did not answer in time: ${c.boatTitle}, ${c.reference}`,
    owner: "Unfortunately, the boat owner did not answer your request in time, so it has been closed. You have not paid anything.",
    paymentSubject: (c: TripContext) => `Payment time expired: ${c.boatTitle}, ${c.reference}`,
    payment: "The booking fee was not paid in time, so the booking did not go through and the time is free again. Nothing was charged.",
    browse: "Choose another date or boat",
    hello: (name: string | null) => (name ? `Hello ${name},` : "Hello,"),
    boat: "Boat", when: "Date and time", ref: "Number",
  },
} as const;

export function guestExpiredEmail(c: TripContext, why: "owner" | "payment", browseUrl: string): EmailMessage | null {
  if (!c.guestEmail) return null;
  const t = EXPIRED_COPY[c.guestLang];
  return {
    to: c.guestEmail,
    subject: why === "owner" ? t.ownerSubject(c) : t.paymentSubject(c),
    text: lines(
      t.hello(c.guestName || null),
      "",
      why === "owner" ? t.owner : t.payment,
      "",
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.guestLang)}`,
      `${t.ref}: ${c.reference}`,
      "",
      `${t.browse}: ${browseUrl}`,
      "",
      "Sharmar"
    ),
  };
}

// ---- Review invitation after the trip (stage E, 24.12.2026) ---------------------------------------

const REVIEW_COPY = {
  ru: {
    subject: (c: TripContext) => `Как прошла прогулка на ${c.boatTitle}?`,
    body: "Спасибо, что выбрали Sharmar! Расскажите, как прошла поездка: оценка и пара слов помогут другим гостям и владельцу лодки.",
    cta: "Оставить отзыв (1 минута)",
    note: "Ссылка действует 60 дней. Отзыв увидят на странице лодки; ваша фамилия и контакты не показываются.",
    hello: (name: string | null) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    boat: "Лодка", when: "Дата и время", ref: "Номер",
  },
  me: {
    subject: (c: TripContext) => `Kako je prošla vožnja na ${c.boatTitle}?`,
    body: "Hvala što ste izabrali Sharmar! Recite nam kako je prošla vožnja: ocjena i par riječi pomoći će drugim gostima i vlasniku plovila.",
    cta: "Ostavite recenziju (1 minut)",
    note: "Link važi 60 dana. Recenzija će biti na stranici plovila; vaše prezime i kontakti se ne prikazuju.",
    hello: (name: string | null) => (name ? `Zdravo, ${name}!` : "Zdravo!"),
    boat: "Plovilo", when: "Datum i vrijeme", ref: "Broj",
  },
  en: {
    subject: (c: TripContext) => `How was your trip on ${c.boatTitle}?`,
    body: "Thank you for choosing Sharmar! Tell us how the trip went: a rating and a few words help other guests and the boat owner.",
    cta: "Leave a review (1 minute)",
    note: "The link works for 60 days. The review appears on the boat page; your surname and contacts are not shown.",
    hello: (name: string | null) => (name ? `Hello ${name},` : "Hello,"),
    boat: "Boat", when: "Date and time", ref: "Number",
  },
} as const;

export function guestReviewInviteEmail(c: TripContext, link: string): EmailMessage | null {
  if (!c.guestEmail) return null;
  const t = REVIEW_COPY[c.guestLang];
  return {
    to: c.guestEmail,
    subject: t.subject(c),
    text: lines(
      t.hello(c.guestName ? c.guestName.split(/\s+/)[0] : null),
      "",
      t.body,
      "",
      `${t.boat}: ${c.boatTitle}`,
      `${t.when}: ${tripWhen(c.tripStart, c.tripEnd, c.guestLang)}`,
      `${t.ref}: ${c.reference}`,
      "",
      `${t.cta}: ${link}`,
      "",
      t.note,
      "",
      "Sharmar"
    ),
  };
}

// ---- Push notifications to the owner (free stage, layer 2) ------------------------------------

export type PushKind = "new_request" | "trip" | "guest_cancelled" | "admin_cancelled" | "test";
export type PushPayload = { title: string; body: string; url: string; tag: string };

function shortWhen(start: Date, end: Date, lang: TripLang): string {
  const day = new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "long", timeZone: TRIP_TIME_ZONE }).format(start);
  const time = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TRIP_TIME_ZONE }).format(d);
  return `${day}, ${time(start)}–${time(end)}`;
}

const PUSH_COPY = {
  ru: {
    new_request: "Новая заявка",
    reply_by: "Ответьте до",
    trip: "Подтвердите выход",
    trip_body: "Пожалуйста, подтвердите поездку или сообщите о проблеме.",
    guest_cancelled: "Гость отменил поездку",
    admin_cancelled: "Заявка отменена администратором",
    freed: "Время снова свободно.",
    test_title: "Sharmar: уведомления включены",
    test_body: "Так будут приходить новые заявки и напоминания о поездках.",
  },
  me: {
    new_request: "Novi zahtjev",
    reply_by: "Odgovorite do",
    trip: "Potvrdite polazak",
    trip_body: "Molimo potvrdite vožnju ili prijavite problem.",
    guest_cancelled: "Gost je otkazao vožnju",
    admin_cancelled: "Administrator je otkazao zahtjev",
    freed: "Vrijeme je ponovo slobodno.",
    test_title: "Sharmar: obavještenja uključena",
    test_body: "Ovako će stizati novi zahtjevi i podsjetnici za vožnje.",
  },
  en: {
    new_request: "New booking request",
    reply_by: "Please reply by",
    trip: "Confirm the trip",
    trip_body: "Please confirm the trip or report a problem.",
    guest_cancelled: "The guest cancelled the trip",
    admin_cancelled: "Cancelled by a Sharmar administrator",
    freed: "The time is free again.",
    test_title: "Sharmar: notifications are on",
    test_body: "New requests and trip reminders will arrive like this.",
  },
} as const;

// Short texts only: no guest contacts, ever (a lock screen is visible to others).
export function pushNotification(
  kind: PushKind,
  lang: TripLang,
  siteUrl: string,
  c?: TripContext | null,
  opts: { due?: Date | null; tripLinkUrl?: string } = {}
): PushPayload {
  const t = PUSH_COPY[lang];
  const base = siteUrl.replace(/\/+$/, "");
  const dashboard = `${base}/${lang}/owner-dashboard`;
  if (kind === "test" || !c) {
    return { title: t.test_title, body: t.test_body, url: dashboard, tag: "sharmar-test" };
  }
  const what = `${c.boatTitle}, ${shortWhen(c.tripStart, c.tripEnd, lang)}`;
  if (kind === "new_request") {
    const due = opts.due ? ` ${t.reply_by} ${dueText(opts.due, lang)}.` : "";
    return { title: `${t.new_request} — ${c.reference}`, body: `${what}.${due}`, url: dashboard, tag: `sharmar-${c.reference}` };
  }
  if (kind === "trip") {
    return {
      title: `${t.trip} — ${c.reference}`,
      body: `${what}. ${t.trip_body}`,
      url: opts.tripLinkUrl || dashboard,
      tag: `sharmar-${c.reference}`,
    };
  }
  const title = kind === "admin_cancelled" ? t.admin_cancelled : t.guest_cancelled;
  return { title: `${title} — ${c.reference}`, body: `${what}. ${t.freed}`, url: dashboard, tag: `sharmar-${c.reference}` };
}
