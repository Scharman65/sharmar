// What the owner changed on a published boat (24.12.2026): the draft row against the published row of the
// same language, in plain words, so the admin checks the changes instead of the whole boat.
import type { AdminLang } from "./adminOwners";

type JsonRecord = Record<string, unknown>;

const LABELS: Record<AdminLang, Record<string, string>> = {
  ru: {
    title: "Название", description: "Описание изменено", capacity: "Гостей", year: "Год", length_m: "Длина, м",
    engine_hp: "Двигатель, л.с.", min_rental_hours: "Минимум, ч", price_per_hour: "Цена в час", price_per_day: "Цена в день",
    price_per_week: "Цена в неделю", marina_name: "Марина", photos: "Фото", instant_booking: "Мгновенная бронь",
    vessel_type: "Тип", propulsion: "Ход", yes: "да", no: "нет", none: "—", photosChanged: "заменены",
  },
  en: {
    title: "Title", description: "Description changed", capacity: "Guests", year: "Year", length_m: "Length, m",
    engine_hp: "Engine, hp", min_rental_hours: "Minimum, h", price_per_hour: "Price per hour", price_per_day: "Price per day",
    price_per_week: "Price per week", marina_name: "Marina", photos: "Photos", instant_booking: "Instant booking",
    vessel_type: "Type", propulsion: "Propulsion", yes: "yes", no: "no", none: "—", photosChanged: "replaced",
  },
  me: {
    title: "Naziv", description: "Opis je izmijenjen", capacity: "Gostiju", year: "Godina", length_m: "Dužina, m",
    engine_hp: "Motor, KS", min_rental_hours: "Minimum, h", price_per_hour: "Cijena po satu", price_per_day: "Cijena po danu",
    price_per_week: "Cijena po sedmici", marina_name: "Marina", photos: "Fotografije", instant_booking: "Trenutna rezervacija",
    vessel_type: "Tip", propulsion: "Pogon", yes: "da", no: "ne", none: "—", photosChanged: "zamijenjene",
  },
};

const PLAIN = ["title", "capacity", "year", "length_m", "engine_hp", "min_rental_hours", "marina_name", "vessel_type", "propulsion"] as const;
const PRICES = ["price_per_hour", "price_per_day", "price_per_week"] as const;

function value(row: JsonRecord, key: string): string {
  const v = row[key];
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function urls(row: JsonRecord): string[] {
  const list = row.image_urls;
  return Array.isArray(list) ? list.map((u) => String(u)) : [];
}

export function boatChanges(draft: JsonRecord | null, published: JsonRecord | null, lang: AdminLang): string[] {
  if (!draft || !published) return [];
  const t = LABELS[lang];
  const show = (v: string) => v || t.none;
  const out: string[] = [];
  for (const key of PLAIN) {
    const a = value(published, key);
    const b = value(draft, key);
    if (a !== b) out.push(`${t[key]}: ${show(a)} → ${show(b)}`);
  }
  for (const key of PRICES) {
    const a = value(published, key);
    const b = value(draft, key);
    if (a !== b) {
      const cur = value(draft, "currency") || "EUR";
      out.push(`${t[key]}: ${a ? `${a} ${cur}` : t.none} → ${b ? `${b} ${cur}` : t.none}`);
    }
  }
  if (value(published, "description") !== value(draft, "description")) out.push(t.description);
  const before = urls(published);
  const after = urls(draft);
  if (before.length !== after.length) out.push(`${t.photos}: ${before.length} → ${after.length}`);
  else if (before.join("|") !== after.join("|")) out.push(`${t.photos}: ${t.photosChanged}`);
  const ib = (row: JsonRecord) => (row.instant_booking === true ? t.yes : t.no);
  if (ib(published) !== ib(draft)) out.push(`${t.instant_booking}: ${ib(published)} → ${ib(draft)}`);
  return out;
}

// The draft and the published row to compare: the admin's language first, else any language with both.
export function draftAndPublished(rows: JsonRecord[], preferredLocale: string): { draft: JsonRecord | null; published: JsonRecord | null } {
  const isPublished = (row: JsonRecord) => Boolean(String(row.publishedAt ?? row.published_at ?? "").trim());
  const pairFor = (locale: string) => ({
    draft: rows.find((row) => row.locale === locale && !isPublished(row)) ?? null,
    published: rows.find((row) => row.locale === locale && isPublished(row)) ?? null,
  });
  const preferred = pairFor(preferredLocale);
  if (preferred.draft && preferred.published) return preferred;
  for (const locale of [...new Set(rows.map((row) => String(row.locale ?? "")))]) {
    const pair = pairFor(locale);
    if (pair.draft && pair.published) return pair;
  }
  return { draft: null, published: null };
}

// The status that is waiting: the draft's (a live boat's published row always says "published").
export function draftModerationStatus(rows: JsonRecord[]): string {
  const draft = rows.find((row) => !String(row.publishedAt ?? row.published_at ?? "").trim());
  return String(draft?.moderation_status ?? "").trim();
}

// Routes of a live boat: changed fields per route, new routes (no published version yet).
const ROUTE_LABELS: Record<AdminLang, Record<string, string>> = {
  ru: { route: "Маршрут", newRoute: "Новый маршрут", title: "название", price: "цена", duration_hours: "часов", max_guests: "гостей", short_description: "описание изменено" },
  en: { route: "Route", newRoute: "New route", title: "title", price: "price", duration_hours: "hours", max_guests: "guests", short_description: "description changed" },
  me: { route: "Ruta", newRoute: "Nova ruta", title: "naziv", price: "cijena", duration_hours: "sati", max_guests: "gostiju", short_description: "opis je izmijenjen" },
};

export function routeChanges(routes: Array<{ rows: JsonRecord[] }>, preferredLocale: string, lang: AdminLang): string[] {
  const t = LABELS[lang];
  const r = ROUTE_LABELS[lang];
  const out: string[] = [];
  for (const route of routes) {
    const { draft, published } = draftAndPublished(route.rows, preferredLocale);
    const anyDraft = draft ?? route.rows.find((row) => !String(row.publishedAt ?? row.published_at ?? "").trim()) ?? null;
    const anyPublished = route.rows.some((row) => Boolean(String(row.publishedAt ?? row.published_at ?? "").trim()));
    if (!anyPublished) {
      if (anyDraft) out.push(`${r.newRoute} «${value(anyDraft, "title") || t.none}»`);
      continue;
    }
    if (!draft || !published) continue;
    const parts: string[] = [];
    for (const key of ["title", "price", "duration_hours", "max_guests"] as const) {
      const a = value(published, key);
      const b = value(draft, key);
      if (a !== b) parts.push(`${r[key]} ${a || t.none} → ${b || t.none}`);
    }
    if (value(published, "short_description") !== value(draft, "short_description")) parts.push(r.short_description);
    if (parts.length) out.push(`${r.route} «${value(published, "title") || t.none}»: ${parts.join(", ")}`);
  }
  return out;
}
