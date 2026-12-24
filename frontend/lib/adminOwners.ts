// Admin "Owners": one card per owner with documents, contacts and the decision (admin restructure 24.12.2026).
// Plain words only: no field names, statuses or raw dates on screen.
import { adminDateTime } from "./adminBookings";

export type AdminLang = "ru" | "en" | "me";
type JsonRecord = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

export const OWNER_STATUS_LABELS: Record<AdminLang, Record<string, string>> = {
  ru: {
    new: "Новый",
    email_verified: "Email подтверждён",
    whatsapp_verified: "WhatsApp подтверждён",
    documents_uploaded: "Ждёт проверки документов",
    under_review: "На проверке",
    approved: "Одобрен",
    rejected: "Отклонён",
    blocked: "Заблокирован",
  },
  en: {
    new: "New",
    email_verified: "Email verified",
    whatsapp_verified: "WhatsApp verified",
    documents_uploaded: "Documents waiting for review",
    under_review: "Under review",
    approved: "Approved",
    rejected: "Rejected",
    blocked: "Blocked",
  },
  me: {
    new: "Novi",
    email_verified: "Email potvrđen",
    whatsapp_verified: "WhatsApp potvrđen",
    documents_uploaded: "Dokumenti čekaju provjeru",
    under_review: "U provjeri",
    approved: "Odobren",
    rejected: "Odbijen",
    blocked: "Blokiran",
  },
};

const UNKNOWN = { ru: "Не указано", en: "Not set", me: "Nije navedeno" } satisfies Record<AdminLang, string>;

export function ownerStatusText(status: unknown, lang: AdminLang): string {
  const key = text(status);
  return OWNER_STATUS_LABELS[lang][key] ?? (key ? OWNER_STATUS_LABELS[lang].new : UNKNOWN[lang]);
}

/** Colour of the owner card: red = the admin has to act, yellow = waiting for the owner, green = fine, grey = closed. */
export type Tone = "red" | "yellow" | "green" | "grey";

export function ownerTone(owner: JsonRecord): Tone {
  const status = text(owner.verification_status);
  if (status === "rejected" || status === "blocked" || text(owner.archived_at)) return "grey";
  if (ownerNeedsAdmin(owner)) return "red";
  if (status === "approved") return "green";
  return "yellow";
}

export const DOCUMENT_LABELS: Record<AdminLang, Record<string, string>> = {
  ru: { passport_document: "Паспорт", identity_document: "Удостоверение личности", license_document: "Лицензия" },
  en: { passport_document: "Passport", identity_document: "Identity document", license_document: "Licence" },
  me: { passport_document: "Pasoš", identity_document: "Lična karta", license_document: "Licenca" },
};

export function documentLabel(field: unknown, lang: AdminLang): string {
  const key = text(field);
  return DOCUMENT_LABELS[lang][key] ?? (lang === "ru" ? "Документ" : lang === "me" ? "Dokument" : "Document");
}

export type OwnerDocument = { id: number; field: string; label: string; href: string };

export function ownerDocuments(owner: JsonRecord, lang: AdminLang): OwnerDocument[] {
  const list = Array.isArray(owner.documents) ? (owner.documents as unknown[]) : [];
  const order = ["passport_document", "identity_document", "license_document"];
  return list
    .filter((item): item is JsonRecord => Boolean(item) && typeof item === "object")
    .map((item) => ({ id: Number(item.id), field: text(item.field) }))
    .filter((item) => Number.isInteger(item.id) && item.id > 0)
    .sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field))
    .map((item) => ({ ...item, label: documentLabel(item.field, lang), href: `/api/admin/owner-documents/${item.id}` }));
}

function hasIdentity(owner: JsonRecord): boolean {
  return ownerDocuments(owner, "en").some((doc) => doc.field === "passport_document" || doc.field === "identity_document");
}

const CLOSED = new Set(["approved", "rejected", "blocked"]);

/** The owner is waiting for an admin decision: identity document uploaded and not decided yet. */
export function ownerNeedsReview(owner: JsonRecord): boolean {
  if (text(owner.archived_at)) return false;
  const status = text(owner.verification_status);
  if (CLOSED.has(status)) return false;
  return status === "documents_uploaded" || status === "under_review" || hasIdentity(owner);
}

/** WhatsApp number given and not yet confirmed by an admin (option 2, decision 23.12.2026). */
export function ownerNeedsWhatsApp(owner: JsonRecord): boolean {
  if (text(owner.archived_at)) return false;
  const status = text(owner.verification_status);
  if (status === "rejected" || status === "blocked") return false;
  return owner.whatsapp_verified !== true && text(owner.whatsapp_number) !== "";
}

/** Something only the admin can do now: decide on documents or confirm the WhatsApp number. */
export function ownerNeedsAdmin(owner: JsonRecord): boolean {
  return ownerNeedsReview(owner) || ownerNeedsWhatsApp(owner);
}

export type OwnerFilter = "admin" | "onboarding" | "approved" | "closed" | "all";

export function ownerMatchesFilter(owner: JsonRecord, filter: OwnerFilter): boolean {
  const status = text(owner.verification_status);
  const closed = status === "rejected" || status === "blocked" || Boolean(text(owner.archived_at));
  if (filter === "all") return true;
  if (filter === "closed") return closed;
  if (filter === "admin") return !closed && ownerNeedsAdmin(owner);
  if (filter === "approved") return !closed && status === "approved";
  return !closed && status !== "approved" && !ownerNeedsAdmin(owner);
}

export function ownerMatchesQuery(owner: JsonRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  const hay = [owner.display_name, owner.username, owner.email].map(text).join(" ").toLowerCase();
  if (hay.includes(q)) return true;
  if (digits.length >= 4) {
    return [owner.phone, owner.whatsapp_number].map((v) => text(v).replace(/\D/g, "")).some((v) => v.includes(digits));
  }
  return false;
}

export function ownerDisplayName(owner: JsonRecord, lang: AdminLang): string {
  return text(owner.display_name) || text(owner.username) || text(owner.email) || UNKNOWN[lang];
}

/** What the admin has to do, and what we are waiting for from the owner, in plain words. */
export function ownerTodo(owner: JsonRecord, lang: AdminLang): { admin: string[]; owner: string[] } {
  const t = {
    ru: { docs: "Проверить документы и решить: одобрить или отклонить", wa: "Написать владельцу в WhatsApp и подтвердить номер", noDocs: "паспорт или удостоверение личности", noWa: "номер WhatsApp в профиле", email: "подтверждение email (письмо со ссылкой)", password: "смену временного пароля при входе" },
    en: { docs: "Check the documents and decide: approve or reject", wa: "Message the owner on WhatsApp and confirm the number", noDocs: "a passport or identity document", noWa: "a WhatsApp number in the profile", email: "e-mail confirmation (the link in the e-mail)", password: "a change of the temporary password at sign-in" },
    me: { docs: "Provjeriti dokumente i odlučiti: odobriti ili odbiti", wa: "Pisati vlasniku na WhatsApp i potvrditi broj", noDocs: "pasoš ili ličnu kartu", noWa: "WhatsApp broj u profilu", email: "potvrdu emaila (link iz mejla)", password: "promjenu privremene lozinke pri prijavi" },
  }[lang];
  const status = text(owner.verification_status);
  const admin: string[] = [];
  const waiting: string[] = [];
  if (CLOSED.has(status) && status !== "approved") return { admin, owner: waiting };
  if (ownerNeedsReview(owner)) admin.push(t.docs);
  if (ownerNeedsWhatsApp(owner)) admin.push(t.wa);
  if (status !== "approved") {
    if (!hasIdentity(owner)) waiting.push(t.noDocs);
    if (owner.whatsapp_verified !== true && !text(owner.whatsapp_number)) waiting.push(t.noWa);
    if (owner.email_verified !== true) waiting.push(t.email);
  }
  if (owner.must_change_password === true) waiting.push(t.password);
  return { admin, owner: waiting };
}

export function ownerDate(value: unknown, lang: AdminLang): string {
  const raw = text(value);
  if (!raw) return UNKNOWN[lang];
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? UNKNOWN[lang] : adminDateTime(parsed.toISOString(), lang);
}

type BoatLike = { documentId: string; rows: JsonRecord[]; primary: JsonRecord };

/** Boats of this owner (any language row linked to the owner's profile). */
export function ownerBoats(owner: JsonRecord, boats: BoatLike[]): Array<{ documentId: string; title: string; status: string }> {
  const id = text(owner.profile_id ?? owner.id);
  if (!id) return [];
  return boats
    .filter((boat) => boat.rows.some((row) => text(row.owner_profile_id) === id))
    .map((boat) => ({ documentId: boat.documentId, title: text(boat.primary.title) || boat.documentId, status: text(boat.primary.moderation_status) }));
}
