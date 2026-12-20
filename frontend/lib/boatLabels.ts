// Catalog and boat-page labels that come from data (boat type, price unit, specs) in the visitor's language.
import type { Lang } from "@/i18n";

export function localizedBoatType(value: unknown, lang: Lang): string {
  const raw = String(value ?? "").trim();

  if (!raw) return "—";

  const normalized = raw.toLowerCase();

  if (
    normalized === "motorboat" ||
    normalized === "motor boat" ||
    normalized === "motor" ||
    normalized === "motor yacht"
  ) {
    if (lang === "ru") return "Моторная яхта";
    if (lang === "me") return "Motorna jahta";
    return "Motorboat";
  }

  if (normalized === "sailboat" || normalized === "sailing boat") {
    if (lang === "ru") return "Парусная яхта";
    if (lang === "me") return "Jedrilica";
    return "Sailboat";
  }

  if (normalized === "catamaran") {
    if (lang === "ru") return "Катамаран";
    if (lang === "me") return "Katamaran";
    return "Catamaran";
  }

  return raw;
}

const UNITS: Record<Lang, { perDay: string; perHour: string; perWeek: string; meters: string; horsepower: string }> = {
  ru: { perDay: "/ день", perHour: "/ час", perWeek: "/ неделя", meters: "м", horsepower: "л. с." },
  me: { perDay: "/ dan", perHour: "/ sat", perWeek: "/ sedmica", meters: "m", horsepower: "KS" },
  en: { perDay: "/ day", perHour: "/ hour", perWeek: "/ week", meters: "m", horsepower: "hp" },
};

export function catalogUnits(lang: Lang) {
  return UNITS[lang] ?? UNITS.en;
}
