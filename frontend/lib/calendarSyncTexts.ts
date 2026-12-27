// Words of the calendar sync block (26.12.2026), for the owner dashboard and the admin boat card.
type L = "ru" | "en" | "me";
const lang3 = (lang: string): L => (lang === "ru" || lang === "me" ? lang : "en");

const ERRORS: Record<string, Record<L, string>> = {
  feed_url_invalid: { ru: "Это не похоже на ссылку календаря. Скопируйте ссылку целиком.", en: "This does not look like a calendar link. Copy the whole link.", me: "Ovo ne liči na link kalendara. Kopirajte cijeli link." },
  feed_url_not_https: { ru: "Нужна ссылка, которая начинается с https:// или webcal://.", en: "The link must start with https:// or webcal://.", me: "Link mora počinjati sa https:// ili webcal://." },
  feed_address_not_allowed: { ru: "Эту ссылку нельзя использовать: адрес не публичный.", en: "This link cannot be used: the address is not public.", me: "Ovaj link se ne može koristiti: adresa nije javna." },
  feed_host_not_found: { ru: "Сайт из ссылки не найден. Проверьте ссылку.", en: "The site in the link was not found. Check the link.", me: "Sajt iz linka nije pronađen. Provjerite link." },
  feed_timeout: { ru: "Календарь не ответил вовремя. Попробуем снова через 15 минут.", en: "The calendar did not answer in time. We will try again in 15 minutes.", me: "Kalendar nije odgovorio na vrijeme. Pokušaćemo ponovo za 15 minuta." },
  feed_too_large: { ru: "Календарь слишком большой (больше 2 МБ).", en: "The calendar is too large (over 2 MB).", me: "Kalendar je prevelik (više od 2 MB)." },
  feed_forbidden: { ru: "Календарь закрыт. Нужна именно секретная или публичная ссылка iCal.", en: "The calendar is private. Use its secret or public iCal link.", me: "Kalendar je zatvoren. Koristite tajni ili javni iCal link." },
  feed_not_found: { ru: "По ссылке календаря нет — возможно, ссылку сменили. Скопируйте новую.", en: "There is no calendar at this link — it may have changed. Copy the new one.", me: "Na ovom linku nema kalendara — možda je promijenjen. Kopirajte novi." },
  feed_http_error: { ru: "Сайт календаря ответил ошибкой. Попробуем снова через 15 минут.", en: "The calendar site answered with an error. We will try again in 15 minutes.", me: "Sajt kalendara je odgovorio greškom. Pokušaćemo ponovo za 15 minuta." },
  feed_too_many_redirects: { ru: "Ссылка ведёт по кругу. Скопируйте ссылку iCal ещё раз.", en: "The link redirects too many times. Copy the iCal link again.", me: "Link previše puta preusmjerava. Ponovo kopirajte iCal link." },
  feed_unreachable: { ru: "Не удалось связаться с сайтом календаря. Попробуем снова через 15 минут.", en: "Could not reach the calendar site. We will try again in 15 minutes.", me: "Nije uspjelo povezivanje sa sajtom kalendara. Pokušaćemo ponovo za 15 minuta." },
  not_a_calendar: { ru: "По ссылке открывается страница, а не календарь. Нужна ссылка iCal (.ics).", en: "The link opens a page, not a calendar. Use the iCal (.ics) link.", me: "Link otvara stranicu, a ne kalendar. Koristite iCal (.ics) link." },
  feed_already_added: { ru: "Эта ссылка уже добавлена.", en: "This link is already added.", me: "Ovaj link je već dodat." },
  feed_limit_reached: { ru: "Можно добавить не больше 5 календарей.", en: "You can add at most 5 calendars.", me: "Možete dodati najviše 5 kalendara." },
  boat_not_found: { ru: "Лодка не найдена. Обновите страницу.", en: "The boat was not found. Refresh the page.", me: "Plovilo nije pronađeno. Osvježite stranicu." },
  boat_not_found_for_owner: { ru: "Эта лодка не найдена в вашем кабинете. Войдите заново.", en: "This boat was not found in your account. Please sign in again.", me: "Ovo plovilo nije pronađeno u vašem nalogu. Prijavite se ponovo." },
};

const FALLBACK: Record<L, string> = {
  ru: "Не удалось выполнить. Обновите страницу и попробуйте ещё раз.",
  en: "Could not do it. Refresh the page and try again.",
  me: "Nije uspjelo. Osvježite stranicu i pokušajte ponovo.",
};

export function calendarSyncErrorText(code: unknown, lang: string): string {
  const key = typeof code === "string" ? code : "";
  return Object.prototype.hasOwnProperty.call(ERRORS, key) ? ERRORS[key][lang3(lang)] : FALLBACK[lang3(lang)];
}

const WARNINGS: Record<string, Record<L, string>> = {
  recurrence_unsupported: {
    ru: "Есть повторяющиеся события не «каждую неделю» — учтён только их первый раз. Еженедельные повторы учитываются полностью.",
    en: "Some repeating events are not weekly — only their first time is counted. Weekly repeats are counted in full.",
    me: "Neki događaji se ne ponavljaju sedmično — računa se samo prvi put. Sedmična ponavljanja se računaju u potpunosti.",
  },
  rdate_ignored: { ru: "Отдельные даты повторов (RDATE) не учитываются.", en: "Extra repeat dates (RDATE) are not counted.", me: "Dodatni datumi ponavljanja (RDATE) se ne računaju." },
  unknown_timezone: { ru: "У части событий неизвестный часовой пояс — взято время Черногории.", en: "Some events have an unknown time zone — Montenegro time is used.", me: "Neki događaji imaju nepoznatu vremensku zonu — koristi se vrijeme Crne Gore." },
  too_many_events: { ru: "Событий больше 2000 — учтены ближайшие 2000.", en: "Over 2000 events — the nearest 2000 are counted.", me: "Više od 2000 događaja — računa se najbližih 2000." },
};

export function calendarSyncWarningText(code: string, lang: string): string | null {
  return WARNINGS[code]?.[lang3(lang)] ?? null;
}

export const CALENDAR_SYNC_COPY: Record<L, Record<string, string>> = {
  ru: {
    title: "Синхронизация календаря",
    intro: "Чтобы лодку не сдали дважды: занятое время из ваших других календаров закрывается в Sharmar, а брони Sharmar видны там.",
    exportTitle: "Ссылка Sharmar для других площадок",
    exportHint: "Вставьте её в разделе импорта календаря (iCal) на другой площадке или в Google/Apple календаре. Там будут видны брони Sharmar, заявки — как «предварительно», и закрытое время. Имён и контактов гостей в ней нет.",
    copy: "Скопировать",
    copied: "Скопировано",
    rotate: "Выпустить новую ссылку",
    rotateConfirm: "Старая ссылка сразу перестанет работать — её нужно будет заменить на всех площадках. Выпустить новую?",
    rotated: "Новая ссылка готова. Замените её на других площадках.",
    importTitle: "Календари, из которых брать занятое время",
    importHint: "Google Calendar: «Настройки календаря» → «Интеграция календаря» → «Секретный адрес в формате iCal». Apple iCloud: «Поделиться» → «Публичный календарь» → скопировать ссылку. Другие площадки: раздел синхронизации или экспорта календаря (iCal).",
    none: "Пока ни одного календаря.",
    url: "Ссылка iCal",
    label: "Название (необязательно)",
    labelPlaceholder: "Например: Click&Boat или Google",
    add: "Добавить и проверить",
    adding: "Проверяю…",
    added: "Календарь добавлен.",
    remove: "Убрать",
    removeConfirm: "Убрать этот календарь? Занятое время из него в Sharmar освободится.",
    yes: "Да, убрать",
    no: "Отмена",
    removed: "Календарь убран.",
    ok: "Работает",
    error: "Ошибка",
    waiting: "Ещё не проверен",
    updated: "обновлено",
    events: "занятых промежутков",
    conflicts: "Наложения на брони Sharmar",
    conflictsHint: "Проверьте, не сдана ли лодка дважды. Если да — напишите в поддержку Sharmar.",
    updatesEvery: "Календари обновляются каждые 15 минут и ещё раз — перед вашим ответом на заявку и перед оплатой гостя. Вокруг занятого в них времени Sharmar оставляет время на подготовку лодки, как между своими поездками.",
    loading: "Загрузка…",
    readOnly: "Только просмотр.",
  },
  en: {
    title: "Calendar sync",
    intro: "So the boat is not rented twice: busy time from your other calendars is closed in Sharmar, and Sharmar bookings show there.",
    exportTitle: "Sharmar link for other platforms",
    exportHint: "Paste it in the calendar import (iCal) section of another platform or in Google/Apple Calendar. It shows Sharmar bookings, requests as tentative, and closed time. No guest names or contacts.",
    copy: "Copy",
    copied: "Copied",
    rotate: "Make a new link",
    rotateConfirm: "The old link stops working at once — you will need to replace it on every platform. Make a new one?",
    rotated: "The new link is ready. Replace it on other platforms.",
    importTitle: "Calendars to take busy time from",
    importHint: "Google Calendar: Settings → Integrate calendar → Secret address in iCal format. Apple iCloud: Share → Public Calendar → copy the link. Other platforms: their calendar sync or export (iCal) section.",
    none: "No calendars yet.",
    url: "iCal link",
    label: "Name (optional)",
    labelPlaceholder: "For example: Click&Boat or Google",
    add: "Add and check",
    adding: "Checking…",
    added: "Calendar added.",
    remove: "Remove",
    removeConfirm: "Remove this calendar? Its busy time in Sharmar will be freed.",
    yes: "Yes, remove",
    no: "Cancel",
    removed: "Calendar removed.",
    ok: "Working",
    error: "Error",
    waiting: "Not checked yet",
    updated: "updated",
    events: "busy periods",
    conflicts: "Overlaps with Sharmar bookings",
    conflictsHint: "Check that the boat is not rented twice. If it is, write to Sharmar support.",
    updatesEvery: "Calendars update every 15 minutes and once more before you answer a request and before a guest pays. Around busy time in them Sharmar keeps time to prepare the boat, as between its own trips.",
    loading: "Loading…",
    readOnly: "View only.",
  },
  me: {
    title: "Sinhronizacija kalendara",
    intro: "Da plovilo ne bude iznajmljeno dva puta: zauzeto vrijeme iz vaših drugih kalendara zatvara se u Sharmar-u, a Sharmar rezervacije se vide tamo.",
    exportTitle: "Sharmar link za druge platforme",
    exportHint: "Zalijepite ga u dio za uvoz kalendara (iCal) na drugoj platformi ili u Google/Apple kalendar. Prikazuje Sharmar rezervacije, zahtjeve kao „privremeno“ i zatvoreno vrijeme. Bez imena i kontakata gostiju.",
    copy: "Kopiraj",
    copied: "Kopirano",
    rotate: "Napravi novi link",
    rotateConfirm: "Stari link odmah prestaje da radi — moraćete ga zamijeniti na svim platformama. Napraviti novi?",
    rotated: "Novi link je spreman. Zamijenite ga na drugim platformama.",
    importTitle: "Kalendari iz kojih se uzima zauzeto vrijeme",
    importHint: "Google Calendar: Podešavanja → Integracija kalendara → Tajna adresa u iCal formatu. Apple iCloud: Dijeli → Javni kalendar → kopirajte link. Druge platforme: dio za sinhronizaciju ili izvoz kalendara (iCal).",
    none: "Još nema kalendara.",
    url: "iCal link",
    label: "Naziv (nije obavezno)",
    labelPlaceholder: "Na primjer: Click&Boat ili Google",
    add: "Dodaj i provjeri",
    adding: "Provjeravam…",
    added: "Kalendar je dodat.",
    remove: "Ukloni",
    removeConfirm: "Ukloniti ovaj kalendar? Njegovo zauzeto vrijeme u Sharmar-u biće oslobođeno.",
    yes: "Da, ukloni",
    no: "Otkaži",
    removed: "Kalendar je uklonjen.",
    ok: "Radi",
    error: "Greška",
    waiting: "Još nije provjeren",
    updated: "ažurirano",
    events: "zauzetih perioda",
    conflicts: "Preklapanja sa Sharmar rezervacijama",
    conflictsHint: "Provjerite da plovilo nije iznajmljeno dva puta. Ako jeste, pišite podršci Sharmar-a.",
    updatesEvery: "Kalendari se ažuriraju svakih 15 minuta i još jednom prije vašeg odgovora na zahtjev i prije plaćanja gosta. Oko zauzetog vremena u njima Sharmar ostavlja vrijeme za pripremu plovila, kao između svojih vožnji.",
    loading: "Učitavanje…",
    readOnly: "Samo pregled.",
  },
};

export function calendarSyncCopy(lang: string) {
  return CALENDAR_SYNC_COPY[lang3(lang)];
}

/** The link other platforms read; the CMS serves it at /api/calendar/<token>.ics. */
export function calendarExportUrl(token: string, cmsBase: string | undefined): string {
  const base = String(cmsBase || "https://api.sharmar.me").trim().replace(/\/+$/, "");
  return `${base}/api/calendar/${encodeURIComponent(token)}.ics`;
}
