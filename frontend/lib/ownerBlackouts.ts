// Owner-closed time ("Закрыть время") as the owner sees it in the cabinet: always in the boat's local time
// (Montenegro), never in UTC, and with readable messages instead of API codes.

export const OWNER_BLACKOUT_TIME_ZONE = "Europe/Podgorica";

type Lang = "ru" | "me" | "en";

function normalizeLang(lang: string): Lang {
  return lang === "ru" || lang === "me" ? lang : "en";
}

function intlLocale(lang: string): string {
  const l = normalizeLang(lang);
  return l === "ru" ? "ru-RU" : l === "me" ? "sr-Latn-ME" : "en-GB";
}

function parts(value: string, timeZone: string) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  const get = (opts: Intl.DateTimeFormatOptions) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", ...opts })
        .formatToParts(date)
        .filter((p) => p.type !== "literal")
        .map((p) => [p.type, p.value])
    );
  const d = get({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  return { date, dayKey: `${d.year}-${d.month}-${d.day}`, time: `${d.hour}:${d.minute}` };
}

// Calendar day (YYYY-MM-DD) of an instant in the boat's time zone.
export function localDayKey(value: Date | string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const p = parts(typeof value === "string" ? value : value.toISOString(), timeZone);
  return p ? p.dayKey : "";
}

function formatDay(date: Date, lang: string, timeZone: string): string {
  return new Intl.DateTimeFormat(intlLocale(lang), { day: "numeric", month: "short", year: "numeric", timeZone }).format(date);
}

// "28 Jan 2027, 10:00–18:00" for one day, "28 Jan 2027, 10:00 – 30 Jan 2027, 18:00" across days.
export function formatBlackoutRange(startUtc: string, endUtc: string, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const s = parts(startUtc, timeZone);
  const e = parts(endUtc, timeZone);
  if (!s || !e) return `${startUtc} – ${endUtc}`;
  if (s.dayKey === e.dayKey) return `${formatDay(s.date, lang, timeZone)}, ${s.time}–${e.time}`;
  return `${formatDay(s.date, lang, timeZone)}, ${s.time} – ${formatDay(e.date, lang, timeZone)}, ${e.time}`;
}

// Closed time as people say it (24.12.2026): whole days read "25 Dec 2026 – 11 Jan 2027 (included)" instead of
// "00:00 – 12 Jan 00:00"; a time is shown only where it is not midnight.
export function formatClosedPeriod(startUtc: string, endUtc: string, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const s = parts(startUtc, timeZone);
  const e = parts(endUtc, timeZone);
  if (!s || !e) return `${startUtc} – ${endUtc}`;
  if (e.time !== "00:00") return formatBlackoutRange(startUtc, endUtc, lang, timeZone);
  const l = normalizeLang(lang);
  const lastDay = parts(new Date(e.date.getTime() - 60_000).toISOString(), timeZone)!;
  const start = s.time === "00:00" ? formatDay(s.date, lang, timeZone) : `${formatDay(s.date, lang, timeZone)}, ${s.time}`;
  const included = l === "ru" ? "включительно" : l === "me" ? "uključivo" : "included";
  if (s.time === "00:00" && s.dayKey === lastDay.dayKey) return `${start} (${l === "ru" ? "весь день" : l === "me" ? "cijeli dan" : "all day"})`;
  return `${start} – ${formatDay(lastDay.date, lang, timeZone)} (${included})`;
}

// Does closed time cover any part of the given local calendar day?
export function blackoutCoversLocalDay(startUtc: string, endUtc: string, dayKey: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): boolean {
  const start = Date.parse(startUtc);
  const end = Date.parse(endUtc);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
  const startKey = localDayKey(new Date(start), timeZone);
  // The end is exclusive: closed until 00:00 does not close the next day.
  const endKey = localDayKey(new Date(end - 1), timeZone);
  return startKey <= dayKey && dayKey <= endKey;
}

const REASON_DEFAULT: Record<Lang, string> = {
  ru: "Закрыто владельцем",
  me: "Zatvorio vlasnik",
  en: "Closed by the owner",
};

export function blackoutReasonText(reason: unknown, lang: string): string {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text || text === "owner_blocked" || text === "blocked") return REASON_DEFAULT[normalizeLang(lang)];
  return text;
}

const ERRORS: Record<string, Record<Lang, string>> = {
  active_booking_conflict: {
    ru: "На это время уже есть бронь или заявка гостя. Если гость ещё ждёт ответа, сначала отклоните его заявку.",
    me: "Za ovo vrijeme već postoji rezervacija ili zahtjev gosta. Ako gost čeka odgovor, prvo odbijte njegov zahtjev.",
    en: "There is already a guest booking or request for this time. If the guest is waiting for your reply, decline the request first.",
  },
  blackout_overlap: {
    ru: "Это время уже закрыто. Измените или удалите прежнее закрытие.",
    me: "Ovo vrijeme je već zatvoreno. Izmijenite ili obrišite prethodno zatvaranje.",
    en: "This time is already closed. Change or delete the earlier closure.",
  },
  end_must_be_after_start: {
    ru: "Окончание должно быть позже начала.",
    me: "Kraj mora biti poslije početka.",
    en: "The end must be after the start.",
  },
  blackout_in_past: {
    ru: "Это время уже прошло.",
    me: "Ovo vrijeme je već prošlo.",
    en: "This time is already over.",
  },
  blackout_too_long: {
    ru: "Слишком длинный период. Закройте не больше 400 дней за раз.",
    me: "Period je predug. Zatvorite najviše 400 dana odjednom.",
    en: "The period is too long. Close at most 400 days at a time.",
  },
  valid_start_utc_and_end_utc_required: {
    ru: "Укажите дату и время начала и окончания.",
    me: "Unesite datum i vrijeme početka i kraja.",
    en: "Enter the start and end date and time.",
  },
  boat_not_found_for_owner: {
    ru: "Эта лодка не найдена в вашем кабинете. Войдите заново.",
    me: "Ovo plovilo nije pronađeno u vašem nalogu. Prijavite se ponovo.",
    en: "This boat was not found in your account. Please sign in again.",
  },
  blackout_not_found: {
    ru: "Это закрытие уже удалено.",
    me: "Ovo zatvaranje je već obrisano.",
    en: "This closure was already deleted.",
  },
  // Closed time set by the Sharmar admin (24.12.2026).
  blackout_closed_by_admin: {
    ru: "Это время закрыл администратор Sharmar. Открыть его может только администратор — напишите в поддержку Sharmar.",
    me: "Ovo vrijeme je zatvorio administrator Sharmar-a. Otvoriti ga može samo administrator — pišite podršci Sharmar-a.",
    en: "This time was closed by the Sharmar admin. Only the admin can open it — please write to Sharmar support.",
  },
  blackout_overlap_admin: {
    ru: "Это время уже закрыл администратор Sharmar.",
    me: "Ovo vrijeme je već zatvorio administrator Sharmar-a.",
    en: "This time is already closed by the Sharmar admin.",
  },
  blackout_closed_by_owner: {
    ru: "Это время закрыл владелец. Открыть его может только владелец в своём кабинете.",
    me: "Ovo vrijeme je zatvorio vlasnik. Otvoriti ga može samo vlasnik u svom nalogu.",
    en: "The owner closed this time. Only the owner can open it in his account.",
  },
  // Calendar sync (26.12.2026): busy time from the owner's other calendar.
  blackout_from_calendar: {
    ru: "Это время занято в другом календаре лодки (синхронизация). Оно освободится само, когда исчезнет там, или уберите ссылку на тот календарь.",
    me: "Ovo vrijeme je zauzeto u drugom kalendaru plovila (sinhronizacija). Oslobodiće se samo kada nestane tamo, ili uklonite link na taj kalendar.",
    en: "This time is busy in another calendar of the boat (sync). It frees up by itself once it is gone there, or remove the link to that calendar.",
  },
  blackout_overlap_calendar: {
    ru: "Это время уже занято в другом календаре лодки (синхронизация).",
    me: "Ovo vrijeme je već zauzeto u drugom kalendaru plovila (sinhronizacija).",
    en: "This time is already busy in another calendar of the boat (sync).",
  },
  reason_required: {
    ru: "Напишите причину: её увидят владелец и журнал.",
    me: "Napišite razlog: vidjeće ga vlasnik i dnevnik.",
    en: "Write a reason: the owner and the log will see it.",
  },
};

const ERROR_FALLBACK: Record<Lang, string> = {
  ru: "Не удалось сохранить. Обновите страницу и попробуйте ещё раз.",
  me: "Čuvanje nije uspjelo. Osvježite stranicu i pokušajte ponovo.",
  en: "Could not save. Refresh the page and try again.",
};

export function blackoutErrorText(code: unknown, lang: string): string {
  const l = normalizeLang(lang);
  const key = typeof code === "string" ? code : "";
  return Object.prototype.hasOwnProperty.call(ERRORS, key) ? ERRORS[key][l] : ERROR_FALLBACK[l];
}

export type ClosedBy = "owner" | "admin" | "calendar";
export type BlackoutConflict = { id: number; reference: string | null; start_utc: string; end_utc: string; closed_by: ClosedBy | null };

// Who closed the time, in the cabinet and the admin.
export function closedByText(closedBy: unknown, lang: string): string {
  const l = normalizeLang(lang);
  if (closedBy === "admin") return l === "ru" ? "Закрыто администратором Sharmar" : l === "me" ? "Zatvorio administrator Sharmar-a" : "Closed by the Sharmar admin";
  if (closedBy === "calendar") return l === "ru" ? "Занято в другом календаре (синхронизация)" : l === "me" ? "Zauzeto u drugom kalendaru (sinhronizacija)" : "Busy in another calendar (sync)";
  return REASON_DEFAULT[l];
}

// The refusal with what blocks it: which guest request and when, or whose closure.
export function blackoutConflictText(code: unknown, conflict: BlackoutConflict | null | undefined, lang: string): string {
  const l = normalizeLang(lang);
  if (!conflict) return blackoutErrorText(code, lang);
  const when = formatBlackoutRange(conflict.start_utc, conflict.end_utc, lang);
  if (code === "active_booking_conflict") {
    const ref = conflict.reference ? `${conflict.reference}, ` : "";
    if (l === "ru") return `На это время есть заявка или бронь гостя (${ref}${when}). Выберите другие даты или сначала решите вопрос с этой заявкой.`;
    if (l === "me") return `Za ovo vrijeme postoji zahtjev ili rezervacija gosta (${ref}${when}). Izaberite druge datume ili prvo riješite taj zahtjev.`;
    return `A guest request or booking holds this time (${ref}${when}). Choose other dates or settle that request first.`;
  }
  if (code === "blackout_overlap" && conflict.closed_by === "calendar") {
    const period = formatClosedPeriod(conflict.start_utc, conflict.end_utc, lang);
    if (l === "ru") return `Эти дни уже заняты в другом календаре лодки: ${period}.`;
    if (l === "me") return `Ovi dani su već zauzeti u drugom kalendaru plovila: ${period}.`;
    return `These days are already busy in another calendar of the boat: ${period}.`;
  }
  if (code === "blackout_overlap") {
    const period = formatClosedPeriod(conflict.start_utc, conflict.end_utc, lang);
    const admin = conflict.closed_by === "admin";
    if (l === "ru") return `Эти дни уже закрыты ${admin ? "администратором Sharmar" : "владельцем"}: ${period}. Выберите другие даты.`;
    if (l === "me") return `Ovi dani su već zatvoreni (${admin ? "administrator Sharmar-a" : "vlasnik"}): ${period}. Izaberite druge datume.`;
    return `These days are already closed by ${admin ? "the Sharmar admin" : "the owner"}: ${period}. Choose other dates.`;
  }
  return blackoutErrorText(code, lang);
}

// ---- Guest requests and bookings in the owner's calendar (24.12.2026) ----
// The CMS sends the slots that make the time busy for guests, without guest names or contacts.

export type OwnerGuestSlotKind = "booked" | "waiting_owner" | "waiting_payment" | "guest_checkout";
export type OwnerGuestSlot = {
  id: number;
  kind: OwnerGuestSlotKind;
  reference: string | null;
  start_utc: string;
  end_utc: string;
  guests: number | null;
  route: string | null;
  owner_response_due_utc: string | null;
};

export const GUEST_SLOT_LABELS: Record<OwnerGuestSlotKind, Record<Lang, string>> = {
  booked: { ru: "Бронь", me: "Rezervacija", en: "Booking" },
  waiting_owner: { ru: "Заявка — ждёт вашего ответа", me: "Zahtjev — čeka vaš odgovor", en: "Request — waiting for your answer" },
  waiting_payment: { ru: "Вы одобрили — ждём оплату гостя", me: "Odobrili ste — čekamo plaćanje gosta", en: "You approved — waiting for the guest to pay" },
  guest_checkout: { ru: "Гость сейчас оформляет", me: "Gost upravo rezerviše", en: "A guest is booking right now" },
};

// Short word for a calendar cell.
export const GUEST_SLOT_SHORT: Record<OwnerGuestSlotKind, Record<Lang, string>> = {
  booked: { ru: "Бронь", me: "Rezervacija", en: "Booked" },
  waiting_owner: { ru: "Заявка", me: "Zahtjev", en: "Request" },
  waiting_payment: { ru: "Ждём оплату", me: "Čeka plaćanje", en: "Awaiting payment" },
  guest_checkout: { ru: "Оформляют", me: "Rezerviše se", en: "Being booked" },
};

export function guestSlotsOnDay(slots: OwnerGuestSlot[], dayKey: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): OwnerGuestSlot[] {
  return slots.filter((slot) => blackoutCoversLocalDay(slot.start_utc, slot.end_utc, dayKey, timeZone));
}

// "10:00–16:00" for that day; a trip over midnight shows "from 22:00" / "until 02:00".
export function slotTimeOnDay(startUtc: string, endUtc: string, dayKey: string, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const s = parts(startUtc, timeZone);
  const e = parts(endUtc, timeZone);
  if (!s || !e) return "";
  const l = normalizeLang(lang);
  const startsToday = s.dayKey === dayKey;
  const endsToday = e.dayKey === dayKey;
  if (startsToday && endsToday) return `${s.time}–${e.time}`;
  if (startsToday) return l === "ru" ? `с ${s.time}` : l === "me" ? `od ${s.time}` : `from ${s.time}`;
  if (endsToday) return l === "ru" ? `до ${e.time}` : l === "me" ? `do ${e.time}` : `until ${e.time}`;
  return l === "ru" ? "весь день" : l === "me" ? "cijeli dan" : "all day";
}

function guestsText(n: number, lang: Lang): string {
  if (lang === "ru") {
    const m10 = n % 10;
    const m100 = n % 100;
    const word = m10 === 1 && m100 !== 11 ? "гость" : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "гостя" : "гостей";
    return `${n} ${word}`;
  }
  if (lang === "me") return `${n} ${n === 1 ? "gost" : "gostiju"}`;
  return `${n} guest${n === 1 ? "" : "s"}`;
}

// One line for the list under the calendar: "SH-8DE4216A · 12 Jan 2027, 10:00–16:00 · Petrovac · 3 guests".
export function guestSlotLine(slot: OwnerGuestSlot, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const l = normalizeLang(lang);
  return [slot.reference, formatBlackoutRange(slot.start_utc, slot.end_utc, lang, timeZone), slot.route, slot.guests ? guestsText(slot.guests, l) : null]
    .filter(Boolean)
    .join(" · ");
}

// What the owner should do, if anything.
export function guestSlotHint(slot: OwnerGuestSlot, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string | null {
  const l = normalizeLang(lang);
  if (slot.kind === "waiting_owner") {
    const due = slot.owner_response_due_utc ? parts(slot.owner_response_due_utc, timeZone) : null;
    const when = due ? `${formatDay(due.date, lang, timeZone)}, ${due.time}` : null;
    if (l === "ru") return `Ответьте по ссылке из письма${when ? ` до ${when}` : ""}. Без ответа заявка закроется, а время освободится.`;
    if (l === "me") return `Odgovorite preko linka iz e-maila${when ? ` do ${when}` : ""}. Bez odgovora zahtjev se zatvara, a termin oslobađa.`;
    return `Answer through the link in the e-mail${when ? ` by ${when}` : ""}. Without an answer the request closes and the time is freed.`;
  }
  if (slot.kind === "booked") {
    if (l === "ru") return "Сбор оплачен. Контакты гостя — в письме о брони.";
    if (l === "me") return "Naknada je plaćena. Kontakti gosta su u e-mailu o rezervaciji.";
    return "The fee is paid. The guest's contacts are in the booking e-mail.";
  }
  return null;
}
