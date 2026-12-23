// Localized names for the static destination pages (countries, cities, rental categories).
import type { Lang } from "@/i18n";

export const CITY_NAMES: Record<string, Record<Lang, string>> = {
  tivat: { en: "Tivat", ru: "Тиват", me: "Tivat" },
  budva: { en: "Budva", ru: "Будва", me: "Budva" },
  kotor: { en: "Kotor", ru: "Котор", me: "Kotor" },
  bar: { en: "Bar", ru: "Бар", me: "Bar" },
  "herceg-novi": { en: "Herceg Novi", ru: "Херцег-Нови", me: "Herceg Novi" },
  dubrovnik: { en: "Dubrovnik", ru: "Дубровник", me: "Dubrovnik" },
  split: { en: "Split", ru: "Сплит", me: "Split" },
  athens: { en: "Athens", ru: "Афины", me: "Atina" },
  mykonos: { en: "Mykonos", ru: "Миконос", me: "Mikonos" },
  santorini: { en: "Santorini", ru: "Санторини", me: "Santorini" },
  corfu: { en: "Corfu", ru: "Корфу", me: "Krf" },
  rhodes: { en: "Rhodes", ru: "Родос", me: "Rodos" },
};

export const COUNTRY_NAMES: Record<string, Record<Lang, string>> = {
  montenegro: { en: "Montenegro", ru: "Черногория", me: "Crna Gora" },
  croatia: { en: "Croatia", ru: "Хорватия", me: "Hrvatska" },
  greece: { en: "Greece", ru: "Греция", me: "Grčka" },
};

/** "in Montenegro" for headings: ru needs the prepositional case. */
export const COUNTRY_IN: Record<string, Record<Lang, string>> = {
  montenegro: { en: "in Montenegro", ru: "в Черногории", me: "u Crnoj Gori" },
  croatia: { en: "in Croatia", ru: "в Хорватии", me: "u Hrvatskoj" },
  greece: { en: "in Greece", ru: "в Греции", me: "u Grčkoj" },
};

export const TYPE_NAMES: Record<string, Record<Lang, { plural: string; seo: string; lower: string }>> = {
  motor: {
    en: { plural: "Motor yachts", seo: "Motor Yacht Rentals", lower: "motor yacht rentals" },
    ru: { plural: "Моторные яхты", seo: "Аренда моторных яхт", lower: "аренда моторных яхт" },
    me: { plural: "Motorne jahte", seo: "Najam motornih jahti", lower: "najam motornih jahti" },
  },
  catamaran: {
    en: { plural: "Catamarans", seo: "Catamaran Rentals", lower: "catamaran rentals" },
    ru: { plural: "Катамараны", seo: "Аренда катамаранов", lower: "аренда катамаранов" },
    me: { plural: "Katamarani", seo: "Najam katamarana", lower: "najam katamarana" },
  },
  sail: {
    en: { plural: "Sailing boats", seo: "Sailing Boat Rentals", lower: "sailing boat rentals" },
    ru: { plural: "Парусные лодки", seo: "Аренда парусных лодок", lower: "аренда парусных лодок" },
    me: { plural: "Jedrilice", seo: "Najam jedrilica", lower: "najam jedrilica" },
  },
};

export function cityNameFor(slug: string, fallback: string, lang: Lang): string {
  return CITY_NAMES[slug]?.[lang] ?? fallback;
}

export function countryNameFor(slug: string, fallback: string, lang: Lang): string {
  return COUNTRY_NAMES[slug]?.[lang] ?? fallback;
}

export function countryInFor(slug: string, fallback: string, lang: Lang): string {
  return COUNTRY_IN[slug]?.[lang] ?? `${lang === "ru" ? "в" : lang === "me" ? "u" : "in"} ${fallback}`;
}

export function typeNamesFor(slug: string, lang: Lang, fallback: { plural: string; seo: string; lower: string }) {
  return TYPE_NAMES[slug]?.[lang] ?? fallback;
}
