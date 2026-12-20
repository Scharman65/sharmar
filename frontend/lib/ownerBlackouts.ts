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
