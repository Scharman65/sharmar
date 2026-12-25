// Admin "Log": admin decisions as plain sentences with names, grouped by day (admin restructure 24.12.2026).
import { ADMIN_BOOKINGS_TIME_ZONE } from "./adminBookings";
import { periodText } from "./adminReports";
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
    admin_closed_time: "закрыл время",
    admin_opened_time: "открыл время",
    review_hidden: "скрыл отзыв",
    review_shown: "вернул на сайт отзыв",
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
    admin_closed_time: "closed time",
    admin_opened_time: "opened time",
    review_hidden: "hid a review",
    review_shown: "restored a review",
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
    admin_closed_time: "zatvorio vrijeme",
    admin_opened_time: "otvorio vrijeme",
    review_hidden: "sakrio recenziju",
    review_shown: "vratio na sajt recenziju",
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

// "у лодки «Oceanis» (25 дек. 2026 г. – 31 мар. 2027 г.)" for admin closed time (24.12.2026).
function closedTimeObject(metadata: unknown, name: string, lang: AdminLang): string {
  const m = metadata && typeof metadata === "object" ? (metadata as JsonRecord) : {};
  const start = text(m.start_utc);
  const end = text(m.end_utc);
  const period = start && end && !Number.isNaN(Date.parse(start)) && !Number.isNaN(Date.parse(end)) ? ` (${periodText({ from: start, to: end }, lang)})` : "";
  const boat = lang === "ru" ? "у лодки" : lang === "me" ? "za plovilo" : "for boat";
  return `${boat} «${name}»${period}`;
}

// "(★★☆☆☆) о лодке «Oceanis»" for hiding or restoring a guest review (stage E).
function reviewObject(metadata: unknown, name: string, lang: AdminLang): string {
  const m = metadata && typeof metadata === "object" ? (metadata as JsonRecord) : {};
  const rating = Number(m.rating);
  const stars = Number.isInteger(rating) && rating >= 1 && rating <= 5 ? `${"★".repeat(rating)}${"☆".repeat(5 - rating)} ` : "";
  const about = lang === "ru" ? "о лодке" : lang === "me" ? "o plovilu" : "about boat";
  return `${stars}${about} «${name}»`;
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
      const object =
        action === "confirm_whatsapp"
          ? `«${name || SOMEONE[lang]}»`
          : action === "admin_closed_time" || action === "admin_opened_time"
            ? closedTimeObject(event.metadata, name || SOMEONE[lang], lang)
            : action === "review_hidden" || action === "review_shown"
              ? reviewObject(event.metadata, name || SOMEONE[lang], lang)
              : `${NOUNS[lang][kind]} «${name || SOMEONE[lang]}»`;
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
