// E-mail to the owner after an admin decision (gap found 28.12.2026: owners were never told that their account
// or boat was approved, sent back for changes or rejected). Best effort: a failed e-mail never undoes the
// decision; the moderation response reports "sent", "failed" or "skipped:<reason>".
import { resendSender } from "../../booking-request/services/trip-confirmation";

export type OwnerDecisionKind =
  | "owner_approved"
  | "owner_changes_requested"
  | "owner_rejected"
  | "boat_published"
  | "boat_changes_requested"
  | "boat_rejected";

export type OwnerLang = "en" | "ru" | "me";

export type OwnerDecisionEmailInput = {
  kind: OwnerDecisionKind;
  lang: OwnerLang;
  firstName: string | null;
  comment: string | null;
  boatTitle: string | null;
  siteUrl: string;
  supportEmail: string;
};

type Copy = {
  hello: (name: string | null) => string;
  subject: Record<OwnerDecisionKind, (boat: string) => string>;
  body: Record<OwnerDecisionKind, (v: { boat: string; comment: string; link: string; support: string }) => string>;
};

const COPY: Record<OwnerLang, Copy> = {
  ru: {
    hello: (name) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    subject: {
      owner_approved: () => "Ваш аккаунт владельца одобрен — Sharmar",
      owner_changes_requested: () => "Нужно исправить данные аккаунта — Sharmar",
      owner_rejected: () => "Аккаунт владельца не одобрен — Sharmar",
      boat_published: (boat) => `Лодка «${boat}» опубликована — Sharmar`,
      boat_changes_requested: (boat) => `Нужно исправить объявление «${boat}» — Sharmar`,
      boat_rejected: (boat) => `Объявление «${boat}» не одобрено — Sharmar`,
    },
    body: {
      owner_approved: ({ link }) =>
        `Мы проверили ваши данные и одобрили аккаунт владельца. Теперь вы можете отправлять лодки на публикацию.\n\nКабинет владельца: ${link}`,
      owner_changes_requested: ({ comment, link }) =>
        `Мы проверили ваши данные, нужно кое-что исправить:\n\n${comment}\n\nИсправьте данные или загрузите документы заново в кабинете владельца: ${link}`,
      owner_rejected: ({ comment, support }) =>
        `К сожалению, мы не можем одобрить аккаунт владельца.\nПричина: ${comment}\n\nЕсли вы считаете, что это ошибка, напишите нам: ${support}`,
      boat_published: ({ boat, link }) =>
        `Лодка «${boat}» прошла проверку и опубликована на сайте вместе с маршрутами. Гости уже могут отправлять заявки.\n\nЗаявки и календарь — в кабинете владельца: ${link}`,
      boat_changes_requested: ({ boat, comment, link }) =>
        `Мы проверили объявление «${boat}», нужно кое-что исправить:\n\n${comment}\n\nПосле исправления снова отправьте лодку на проверку в кабинете владельца: ${link}`,
      boat_rejected: ({ boat, comment, support }) =>
        `К сожалению, мы не можем опубликовать объявление «${boat}».\nПричина: ${comment}\n\nЕсли вы считаете, что это ошибка, напишите нам: ${support}`,
    },
  },
  en: {
    hello: (name) => (name ? `Hello ${name},` : "Hello,"),
    subject: {
      owner_approved: () => "Your owner account is approved — Sharmar",
      owner_changes_requested: () => "Please update your owner account — Sharmar",
      owner_rejected: () => "Your owner account was not approved — Sharmar",
      boat_published: (boat) => `“${boat}” is now live — Sharmar`,
      boat_changes_requested: (boat) => `Please update your listing “${boat}” — Sharmar`,
      boat_rejected: (boat) => `Your listing “${boat}” was not approved — Sharmar`,
    },
    body: {
      owner_approved: ({ link }) =>
        `We have checked your details and approved your owner account. You can now submit boats for publication.\n\nOwner dashboard: ${link}`,
      owner_changes_requested: ({ comment, link }) =>
        `We have checked your details and something needs to be corrected:\n\n${comment}\n\nPlease update your details or upload the documents again in your owner dashboard: ${link}`,
      owner_rejected: ({ comment, support }) =>
        `Unfortunately we cannot approve your owner account.\nReason: ${comment}\n\nIf you think this is a mistake, please write to us: ${support}`,
      boat_published: ({ boat, link }) =>
        `Your boat “${boat}” has been checked and is now published on the site together with its routes. Guests can already send requests.\n\nRequests and the calendar are in your owner dashboard: ${link}`,
      boat_changes_requested: ({ boat, comment, link }) =>
        `We have checked your listing “${boat}” and something needs to be corrected:\n\n${comment}\n\nAfter the changes, submit the boat for review again in your owner dashboard: ${link}`,
      boat_rejected: ({ boat, comment, support }) =>
        `Unfortunately we cannot publish your listing “${boat}”.\nReason: ${comment}\n\nIf you think this is a mistake, please write to us: ${support}`,
    },
  },
  me: {
    hello: (name) => (name ? `Zdravo, ${name}!` : "Zdravo!"),
    subject: {
      owner_approved: () => "Vaš vlasnički nalog je odobren — Sharmar",
      owner_changes_requested: () => "Potrebne su izmjene na nalogu — Sharmar",
      owner_rejected: () => "Vlasnički nalog nije odobren — Sharmar",
      boat_published: (boat) => `Plovilo „${boat}“ je objavljeno — Sharmar`,
      boat_changes_requested: (boat) => `Potrebne su izmjene oglasa „${boat}“ — Sharmar`,
      boat_rejected: (boat) => `Oglas „${boat}“ nije odobren — Sharmar`,
    },
    body: {
      owner_approved: ({ link }) =>
        `Provjerili smo vaše podatke i odobrili vlasnički nalog. Sada možete slati plovila na objavu.\n\nVlasnički panel: ${link}`,
      owner_changes_requested: ({ comment, link }) =>
        `Provjerili smo vaše podatke i potrebno je ispraviti sljedeće:\n\n${comment}\n\nIspravite podatke ili ponovo pošaljite dokumente u vlasničkom panelu: ${link}`,
      owner_rejected: ({ comment, support }) =>
        `Nažalost, ne možemo odobriti vlasnički nalog.\nRazlog: ${comment}\n\nAko mislite da je u pitanju greška, pišite nam: ${support}`,
      boat_published: ({ boat, link }) =>
        `Vaše plovilo „${boat}“ je prošlo provjeru i objavljeno je na sajtu zajedno sa rutama. Gosti već mogu slati upite.\n\nUpiti i kalendar su u vlasničkom panelu: ${link}`,
      boat_changes_requested: ({ boat, comment, link }) =>
        `Provjerili smo oglas „${boat}“ i potrebno je ispraviti sljedeće:\n\n${comment}\n\nNakon izmjena ponovo pošaljite plovilo na provjeru u vlasničkom panelu: ${link}`,
      boat_rejected: ({ boat, comment, support }) =>
        `Nažalost, ne možemo objaviti oglas „${boat}“.\nRazlog: ${comment}\n\nAko mislite da je u pitanju greška, pišite nam: ${support}`,
    },
  },
};

export function ownerLang(value: unknown): OwnerLang {
  return value === "ru" || value === "me" ? value : "en";
}

/** Plain-text e-mail (same style as the trip e-mails). */
export function buildOwnerDecisionEmail(input: OwnerDecisionEmailInput): { subject: string; text: string } {
  const copy = COPY[input.lang];
  const boat = (input.boatTitle || "").trim() || "Sharmar";
  const link = `${input.siteUrl.replace(/\/+$/, "")}/${input.lang}/owner-dashboard`;
  const comment = (input.comment || "").trim() || "—";
  return {
    subject: copy.subject[input.kind](boat),
    text: `${copy.hello((input.firstName || "").trim() || null)}\n\n${copy.body[input.kind]({
      boat,
      comment,
      link,
      support: input.supportEmail,
    })}\n\nSharmar`,
  };
}

type Raw = { db: { connection: { raw(sql: string, bindings?: unknown[]): Promise<unknown> } } };

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: Array<Record<string, unknown>> }).rows;
  }
  return [];
}

type Contact = { email: string; firstName: string | null; lang: OwnerLang };

const CONTACT_SQL = `select u.email, p.first_name, p.preferred_language
  from public.owner_profiles p
  join public.owner_profiles_user_lnk l on l.owner_profile_id = p.id
  join public.up_users u on u.id = l.user_id`;

async function contactBy(cms: Raw, where: "p.id" | "u.id", id: number): Promise<Contact | null> {
  const rows = rowsOf(await cms.db.connection.raw(`${CONTACT_SQL} where ${where} = ? order by p.published_at nulls first limit 1`, [id]));
  const email = String(rows[0]?.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const firstName = typeof rows[0]?.first_name === "string" ? (rows[0].first_name as string) : null;
  return { email, firstName, lang: ownerLang(rows[0]?.preferred_language) };
}

async function boatTitleFor(cms: Raw, boatDocumentId: string, lang: OwnerLang): Promise<string | null> {
  const locale = lang === "me" ? "sr-Latn-ME" : lang;
  const rows = rowsOf(
    await cms.db.connection.raw(
      "select locale, title from public.boats where document_id = ? order by published_at nulls first",
      [boatDocumentId]
    )
  );
  const pick = rows.find((row) => row.locale === locale) ?? rows.find((row) => row.locale === "en") ?? rows[0];
  const title = typeof pick?.title === "string" ? pick.title.trim().replace(/\.+$/, "") : "";
  return title || null;
}

export type OwnerDecisionTarget =
  | { profileId: number; boatDocumentId?: undefined }
  | { boatDocumentId: string; profileId?: undefined };

async function boatOwnerUserId(cms: Raw, boatDocumentId: string): Promise<number | null> {
  const rows = rowsOf(
    await cms.db.connection.raw(
      "select coalesce(owner_user_id, created_by_id) as user_id from public.boats where document_id = ? and coalesce(owner_user_id, created_by_id) is not null order by published_at nulls first limit 1",
      [boatDocumentId]
    )
  );
  const id = Number(rows[0]?.user_id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export type OwnerNotifier = (input: {
  kind: OwnerDecisionKind;
  target: OwnerDecisionTarget;
  comment: string | null;
  eventKey: string;
}) => Promise<string>;

/** Builds the notifier from the environment; without Resend settings every call returns "skipped:not_configured". */
export function ownerNotifierFromEnv(
  cms: Raw,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  log: (message: string) => void = () => undefined
): OwnerNotifier {
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const from = String(env.TRIP_EMAIL_FROM || env.BOOKING_NOTIFY_FROM || "").trim();
  const siteUrl = String(env.PUBLIC_SITE_URL || env.SITE_URL || "").trim();
  const supportEmail = String(env.SUPPORT_EMAIL || "support@sharmar.me").trim();
  const configured = Boolean(apiKey && from && /^https:\/\/[^/\s]+/.test(siteUrl));
  const send = configured ? resendSender(apiKey, from, fetchImpl) : null;

  return async ({ kind, target, comment, eventKey }) => {
    if (!send) return "skipped:not_configured";
    try {
      let contact: Contact | null = null;
      if (target.profileId) {
        contact = await contactBy(cms, "p.id", target.profileId);
      } else if (target.boatDocumentId) {
        const userId = await boatOwnerUserId(cms, target.boatDocumentId);
        contact = userId ? await contactBy(cms, "u.id", userId) : null;
      }
      if (!contact) return "skipped:no_owner_email";
      const boatTitle = target.boatDocumentId ? await boatTitleFor(cms, target.boatDocumentId, contact.lang) : null;
      const message = buildOwnerDecisionEmail({
        kind,
        lang: contact.lang,
        firstName: contact.firstName,
        comment,
        boatTitle,
        siteUrl,
        supportEmail,
      });
      const result = await send({ to: contact.email, subject: message.subject, text: message.text }, `owner-decision:${kind}:${eventKey}`);
      if (result !== "sent") log(`owner decision e-mail ${kind} failed`);
      return result;
    } catch {
      log(`owner decision e-mail ${kind} failed`);
      return "failed";
    }
  };
}
