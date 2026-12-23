// Owner cabinet labels for values that come from data: listing type, hours, dates and prices,
// in the owner's language and in Montenegro time.
import { OWNER_BLACKOUT_TIME_ZONE } from "./ownerBlackouts";

type Lang = "ru" | "me" | "en";

function normalizeLang(lang: string): Lang {
  return lang === "ru" || lang === "me" ? lang : "en";
}

const LISTING: Record<string, Record<Lang, string>> = {
  rent: { ru: "аренда", me: "najam", en: "rent" },
  sale: { ru: "продажа", me: "prodaja", en: "sale" },
};

export function listingTypeLabel(value: unknown, lang: string): string {
  const key = typeof value === "string" ? value.trim().toLowerCase() : "";
  const l = normalizeLang(lang);
  if (Object.prototype.hasOwnProperty.call(LISTING, key)) return LISTING[key][l];
  return key || "—";
}

export function hoursText(value: unknown, lang: string): string {
  const n = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
  return `${n} ${normalizeLang(lang) === "ru" ? "ч" : "h"}`;
}

// "25 июл. 2026 г., 23:21" from "2026-07-25T21:21:01.211Z"; unreadable values stay as they are.
export function ownerDateTimeText(value: unknown, lang: string, timeZone = OWNER_BLACKOUT_TIME_ZONE): string {
  const text = typeof value === "string" ? value : "";
  const ms = Date.parse(text);
  if (!text || !Number.isFinite(ms)) return text || "—";
  const l = normalizeLang(lang);
  const locale = l === "ru" ? "ru-RU" : l === "me" ? "sr-Latn-ME" : "en-GB";
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(ms));
}

// "650 EUR", or just "—" when there is no price (never "— EUR").
export function priceText(value: unknown, currency: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${n} ${typeof currency === "string" && currency ? currency : "EUR"}`;
}
