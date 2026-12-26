// Owner dashboard errors in the owner's language. The API answers with English messages or codes
// ("maxGuests is invalid", "boat_update_failed"); the owner saw them as-is (25.12.2026).
type L = "ru" | "en" | "me";
type Words = Record<L, string>;

const EXACT: Record<string, Words> = {
  "title is required": { ru: "Укажите название.", en: "Enter a title.", me: "Unesite naziv." },
  "title is too long": { ru: "Название слишком длинное.", en: "The title is too long.", me: "Naziv je predug." },
  "capacity must be >= 1": { ru: "Вместимость — не меньше 1 гостя.", en: "Capacity must be at least 1 guest.", me: "Kapacitet mora biti najmanje 1 gost." },
  "homeMarinaId is invalid": { ru: "Выберите марину из списка.", en: "Choose a marina from the list.", me: "Izaberite marinu sa liste." },
  home_marina_not_found: { ru: "Выберите марину из списка.", en: "Choose a marina from the list.", me: "Izaberite marinu sa liste." },
  "maxGuests is invalid": { ru: "Число гостей указано неверно.", en: "The number of guests is not valid.", me: "Broj gostiju nije ispravan." },
  "maxGuests is out of range": { ru: "Гостей больше, чем вмещает лодка.", en: "More guests than the boat holds.", me: "Više gostiju nego što brod prima." },
  "minRentalHours must be an integer from 1 to 24": { ru: "Минимум часов — целое число от 1 до 24.", en: "Minimum hours must be a whole number from 1 to 24.", me: "Minimum sati mora biti cijeli broj od 1 do 24." },
  "durationHours must be between 0 and 24": { ru: "Длительность маршрута — до 24 часов.", en: "A route lasts up to 24 hours.", me: "Ruta traje najviše 24 sata." },
  "price must be between 0 and 1000000": { ru: "Проверьте цену.", en: "Check the price.", me: "Provjerite cijenu." },
  "Maximum 8 images per listing": { ru: "Не больше 8 фото у лодки.", en: "At most 8 photos per boat.", me: "Najviše 8 fotografija po brodu." },
  "Maximum 10 gallery images": { ru: "Не больше 10 фото у маршрута.", en: "At most 10 photos per route.", me: "Najviše 10 fotografija po ruti." },
  "Maximum 3 experiences per boat": { ru: "У лодки может быть не больше 3 маршрутов.", en: "A boat can have at most 3 routes.", me: "Brod može imati najviše 3 rute." },
  "Experiences are allowed only for rental boats": { ru: "Маршруты есть только у лодок в аренду.", en: "Routes are only for rental boats.", me: "Rute postoje samo za brodove za iznajmljivanje." },
  "Experience has booking dependencies": { ru: "У маршрута есть брони — удалить его нельзя.", en: "This route has bookings and cannot be deleted.", me: "Ruta ima rezervacije i ne može se obrisati." },
  owner_contact_verification_required: { ru: "Сначала подтвердите email и телефон.", en: "Confirm your email and phone first.", me: "Prvo potvrdite email i telefon." },
  // Calendar sync (26.12.2026)
  calendar_busy: {
    ru: "Это время занято в другом календаре лодки (синхронизация) — гость не сможет его оплатить. Отклоните заявку или освободите время в том календаре и подтвердите снова.",
    en: "This time is busy in another calendar of the boat (sync) — the guest could not pay for it. Decline the request, or free the time in that calendar and confirm again.",
    me: "Ovo vrijeme je zauzeto u drugom kalendaru plovila (sinhronizacija) — gost ga ne bi mogao platiti. Odbijte zahtjev ili oslobodite vrijeme u tom kalendaru i ponovo potvrdite.",
  },
  calendar_not_refreshed: {
    ru: "Подтверждено. Внимание: один из ваших других календарей сейчас не открылся — проверьте сами, что это время там свободно.",
    en: "Confirmed. Note: one of your other calendars could not be read just now — check yourself that this time is free there.",
    me: "Potvrđeno. Pažnja: jedan od vaših drugih kalendara trenutno se nije otvorio — sami provjerite da je ovo vrijeme tamo slobodno.",
  },
  "currency must be EUR": { ru: "Цены указываются в евро.", en: "Prices are in euros.", me: "Cijene su u eurima." },
};

const OUT_OF_RANGE: Record<string, Words> = {
  lengthM: { ru: "длина", en: "length", me: "dužina" },
  year: { ru: "год", en: "year", me: "godina" },
  engineHp: { ru: "мощность", en: "engine power", me: "snaga motora" },
  rentPriceHour: { ru: "цена за час", en: "price per hour", me: "cijena po satu" },
  rentPriceDay: { ru: "цена за день", en: "price per day", me: "cijena po danu" },
  rentPriceWeek: { ru: "цена за неделю", en: "price per week", me: "cijena po nedjelji" },
  salePrice: { ru: "цена продажи", en: "sale price", me: "prodajna cijena" },
};

const GENERIC: Words = {
  ru: "Не удалось сохранить. Попробуйте ещё раз; если повторится — напишите в поддержку",
  en: "Could not save. Please try again; if it happens again, contact support",
  me: "Čuvanje nije uspjelo. Pokušajte ponovo; ako se ponovi, javite se podršci",
};

export function ownerErrorText(lang: string, raw: string | null | undefined): string {
  const l: L = lang === "ru" || lang === "me" ? lang : "en";
  const message = String(raw ?? "").trim();
  if (!message) return `${GENERIC[l]}.`;
  const exact = EXACT[message];
  if (exact) return exact[l];
  const range = /^(\w+) is out of range$/.exec(message);
  if (range && OUT_OF_RANGE[range[1]]) {
    const field = OUT_OF_RANGE[range[1]][l];
    return l === "ru" ? `Проверьте поле «${field}».` : l === "me" ? `Provjerite polje „${field}“.` : `Check the ${field}.`;
  }
  // Already a sentence in the owner's language (texts written by the dashboard itself).
  if (l !== "en" && /[А-Яа-яЁёČčĆćŠšŽžĐđ]/.test(message)) return message;
  // Codes and technical English: a plain sentence plus the code for support.
  return `${GENERIC[l]} (${message}).`;
}
