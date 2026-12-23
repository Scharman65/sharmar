// Readable texts for the CMS publication blockers (publish_logical_boat). Before this the admin saw raw codes
// such as "route_media_required:xo1tjoenq8bumdhzasyn6w11".
export type BlockerLang = "ru" | "en" | "me";

const LOCALE_LABEL: Record<string, string> = { ru: "RU", en: "EN", "sr-Latn-ME": "ME" };

const TEXT: Record<BlockerLang, Record<string, string>> = {
  ru: {
    required_boat_locales_missing: "У лодки нет версии на одном из языков (RU, EN, ME).",
    required_boat_locales_incomplete: "В одной из языковых версий лодки нет названия или адреса страницы.",
    duplicate_boat_localizations: "У лодки есть лишние копии языковой версии.",
    boat_moderation_state_blocks_publication: "Лодка не прошла проверку: сначала одобрите её.",
    boat_owner_missing: "У лодки нет владельца.",
    owner_not_approved: "Владелец ещё не одобрен.",
    owner_document_required: "Владелец не загрузил документ.",
    boat_media_required: "У лодки нет фотографий.",
    marina_required: "Не указана марина.",
    linked_routes_required: "У лодки нет ни одного маршрута.",
    boat_translation_needed: "Лодка не переведена: {locales}. Откройте «Переводы» и переведите заново.",
    route_required_locales_missing: "У маршрута «{route}» нет версии на одном из языков.",
    route_required_locales_incomplete: "В маршруте «{route}» не заполнены название, длительность или цена.",
    duplicate_route_localizations: "У маршрута «{route}» лишние копии языковой версии.",
    route_max_guests_required: "В маршруте «{route}» не указано число гостей.",
    route_boat_capacity_required: "У лодки не указана вместимость (нужна для маршрута «{route}»).",
    route_max_guests_exceeds_boat_capacity: "В маршруте «{route}» гостей больше, чем вмещает лодка.",
    invalid_boat_route_relation: "Маршрут «{route}» привязан не к этой лодке.",
    route_moderation_state_blocks_publication: "Маршрут «{route}» не одобрен.",
    route_media_required: "У маршрута «{route}» нет фото.",
    route_translation_needed: "Маршрут «{route}» не переведён: {locales}.",
  },
  en: {
    required_boat_locales_missing: "The boat is missing a language version (RU, EN, ME).",
    required_boat_locales_incomplete: "A boat language version has no title or page address.",
    duplicate_boat_localizations: "The boat has duplicate language versions.",
    boat_moderation_state_blocks_publication: "The boat has not passed review: approve it first.",
    boat_owner_missing: "The boat has no owner.",
    owner_not_approved: "The owner is not approved yet.",
    owner_document_required: "The owner has not uploaded a document.",
    boat_media_required: "The boat has no photos.",
    marina_required: "The marina is missing.",
    linked_routes_required: "The boat has no routes.",
    boat_translation_needed: "The boat is not translated: {locales}. Open Translations and translate again.",
    route_required_locales_missing: "Route “{route}” is missing a language version.",
    route_required_locales_incomplete: "Route “{route}” has no title, duration or price in a language version.",
    duplicate_route_localizations: "Route “{route}” has duplicate language versions.",
    route_max_guests_required: "Route “{route}” has no guest limit.",
    route_boat_capacity_required: "The boat has no capacity (needed for route “{route}”).",
    route_max_guests_exceeds_boat_capacity: "Route “{route}” allows more guests than the boat holds.",
    invalid_boat_route_relation: "Route “{route}” is linked to another boat.",
    route_moderation_state_blocks_publication: "Route “{route}” is not approved.",
    route_media_required: "Route “{route}” has no photo.",
    route_translation_needed: "Route “{route}” is not translated: {locales}.",
  },
  me: {
    required_boat_locales_missing: "Plovilu nedostaje jezička verzija (RU, EN, ME).",
    required_boat_locales_incomplete: "Jezička verzija plovila nema naziv ili adresu stranice.",
    duplicate_boat_localizations: "Plovilo ima duple jezičke verzije.",
    boat_moderation_state_blocks_publication: "Plovilo nije prošlo provjeru: prvo ga odobrite.",
    boat_owner_missing: "Plovilo nema vlasnika.",
    owner_not_approved: "Vlasnik još nije odobren.",
    owner_document_required: "Vlasnik nije postavio dokument.",
    boat_media_required: "Plovilo nema fotografija.",
    marina_required: "Marina nije navedena.",
    linked_routes_required: "Plovilo nema nijednu rutu.",
    boat_translation_needed: "Plovilo nije prevedeno: {locales}. Otvorite „Prevodi“ i prevedite ponovo.",
    route_required_locales_missing: "Ruti „{route}” nedostaje jezička verzija.",
    route_required_locales_incomplete: "Ruta „{route}” nema naziv, trajanje ili cijenu u jezičkoj verziji.",
    duplicate_route_localizations: "Ruta „{route}” ima duple jezičke verzije.",
    route_max_guests_required: "Ruta „{route}” nema broj gostiju.",
    route_boat_capacity_required: "Plovilo nema kapacitet (potreban za rutu „{route}”).",
    route_max_guests_exceeds_boat_capacity: "Ruta „{route}” dozvoljava više gostiju nego što plovilo prima.",
    invalid_boat_route_relation: "Ruta „{route}” je povezana sa drugim plovilom.",
    route_moderation_state_blocks_publication: "Ruta „{route}” nije odobrena.",
    route_media_required: "Ruta „{route}” nema fotografiju.",
    route_translation_needed: "Ruta „{route}” nije prevedena: {locales}.",
  },
};

/** "code", "code:routeDocumentId", "code:locales" or "route_translation_needed:routeDocumentId:locales". */
export function publishBlockerText(blocker: string, lang: BlockerLang, routeTitle: (documentId: string) => string | null): string {
  const [code, first = "", second = ""] = blocker.split(":");
  const template = TEXT[lang][code];
  if (!template) return blocker;
  const isBoatLocales = code === "boat_translation_needed";
  const routeId = isBoatLocales ? "" : first;
  const localeList = (isBoatLocales ? first : second)
    .split(",")
    .filter(Boolean)
    .map((locale) => LOCALE_LABEL[locale] ?? locale)
    .join(", ");
  return template
    .replace("{route}", routeId ? routeTitle(routeId) || routeId : "")
    .replace("{locales}", localeList);
}
