// Admin "Log": admin decisions as plain sentences with names, grouped by day (admin restructure 24.12.2026).
import { ADMIN_BOOKINGS_TIME_ZONE } from "./adminBookings";
import type { AdminLang } from "./adminOwners";

type JsonRecord = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

export type JournalKind = "owner" | "boat" | "route" | "other";
export type JournalLine = { key: string; kind: JournalKind; day: string; time: string; sentence: string; comment: string | null; actor: string };

const ACTIONS: Record<AdminLang, Record<string, string>> = {
  ru: {
    start_review: "взял на проверку",
    request_changes: "попросил доработать",
    reject: "отклонил",
    approve: "одобрил",
    publish: "опубликовал",
    unpublish: "снял с публикации",
    archive: "отправил в архив",
    verify: "подтвердил",
    block: "заблокировал",
    confirm_whatsapp: "подтвердил номер WhatsApp владельца",
    publish_logical_boat: "опубликовал со всеми языками и маршрутами",
  },
  en: {
    start_review: "started reviewing",
    request_changes: "asked for changes to",
    reject: "rejected",
    approve: "approved",
    publish: "published",
    unpublish: "unpublished",
    archive: "archived",
    verify: "verified",
    block: "blocked",
    confirm_whatsapp: "confirmed the WhatsApp number of",
    publish_logical_boat: "published with all languages and routes:",
  },
  me: {
    start_review: "preuzeo na provjeru",
    request_changes: "zatražio dopune za",
    reject: "odbio",
    approve: "odobrio",
    publish: "objavio",
    unpublish: "povukao iz objave",
    archive: "arhivirao",
    verify: "potvrdio",
    block: "blokirao",
    confirm_whatsapp: "potvrdio WhatsApp broj vlasnika",
    publish_logical_boat: "objavio sa svim jezicima i rutama:",
  },
};

const NOUNS: Record<AdminLang, Record<JournalKind, string>> = {
  ru: { owner: "владельца", boat: "лодку", route: "маршрут", other: "запись" },
  en: { owner: "owner", boat: "boat", route: "route", other: "record" },
  me: { owner: "vlasnika", boat: "plovilo", route: "rutu", other: "zapis" },
};

const ADMIN = { ru: "Админ", en: "Admin", me: "Admin" } satisfies Record<AdminLang, string>;
const SOMEONE = { ru: "без названия", en: "untitled", me: "bez naziva" } satisfies Record<AdminLang, string>;
const DAY = { ru: { today: "Сегодня", yesterday: "Вчера" }, en: { today: "Today", yesterday: "Yesterday" }, me: { today: "Danas", yesterday: "Juče" } };

function kindOf(entityType: string): JournalKind {
  if (entityType === "owner_profile" || entityType === "owner") return "owner";
  if (entityType === "boat") return "boat";
  if (entityType === "experience" || entityType === "route") return "route";
  return "other";
}

const LOCALES: Record<AdminLang, string> = { ru: "ru-RU", en: "en-GB", me: "sr-Latn-ME" };

function dayKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ADMIN_BOOKINGS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function journalLines(
  events: JsonRecord[],
  names: { owners: Record<string, string>; boats: Record<string, string>; routes: Record<string, string> },
  lang: AdminLang,
  now = new Date()
): JournalLine[] {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  return events
    .map((event, index) => {
      const at = new Date(text(event.occurred_at));
      const kind = kindOf(text(event.entity_type));
      const action = text(event.action);
      const id = text(event.entity_id);
      const doc = text(event.entity_document_id);
      const name =
        kind === "owner" ? names.owners[id] : kind === "boat" ? names.boats[doc] : kind === "route" ? names.routes[doc] : "";
      const verb = ACTIONS[lang][action] ?? action.replace(/_/g, " ");
      const actorRaw = text(event.actor);
      const actor = !actorRaw || /admin/i.test(actorRaw) ? ADMIN[lang] : actorRaw;
      const object = action === "confirm_whatsapp" ? `«${name || SOMEONE[lang]}»` : `${NOUNS[lang][kind]} «${name || SOMEONE[lang]}»`;
      const valid = !Number.isNaN(at.getTime());
      const key = valid ? dayKey(at) : "";
      const day = !valid
        ? "—"
        : key === today
          ? DAY[lang].today
          : key === yesterday
            ? DAY[lang].yesterday
            : new Intl.DateTimeFormat(LOCALES[lang], { timeZone: ADMIN_BOOKINGS_TIME_ZONE, day: "numeric", month: "long", year: "numeric" }).format(at);
      const time = valid ? new Intl.DateTimeFormat(LOCALES[lang], { timeZone: ADMIN_BOOKINGS_TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(at) : "";
      return {
        key: `${text(event.id) || index}`,
        kind,
        day,
        time,
        sentence: `${actor} ${verb} ${object}`,
        comment: text(event.comment) || null,
        actor,
        sortAt: valid ? at.getTime() : 0,
      };
    })
    .sort((a, b) => b.sortAt - a.sortAt)
    .map((line) => {
      const { sortAt, ...rest } = line;
      void sortAt;
      return rest;
    });
}
