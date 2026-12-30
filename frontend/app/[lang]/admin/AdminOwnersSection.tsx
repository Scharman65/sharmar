"use client";

// Admin "Owners": owners and their documents in one place, one card per owner (admin restructure 24.12.2026).
// Technical editing (create, replace, delete records) is hidden at the bottom.
import { useMemo, useState } from "react";

import type { Lang } from "@/i18n";
import AdminCrudManager from "./AdminCrudManager";
import AdminModerationActions from "./AdminModerationActions";
import { ownerWhatsAppConfirmLink } from "@/lib/adminOwnerWhatsApp";
import {
  ownerBoats,
  ownerDate,
  ownerDisplayName,
  ownerDocuments,
  ownerMatchesFilter,
  ownerMatchesQuery,
  ownerStatusText,
  ownerTodo,
  ownerTone,
  type AdminLang,
  type OwnerFilter,
} from "@/lib/adminOwners";

type JsonRecord = Record<string, unknown>;
type BoatLike = { documentId: string; rows: JsonRecord[]; primary: JsonRecord };

type Props = {
  lang: Lang;
  owners: JsonRecord[];
  documentRows: JsonRecord[];
  boats: BoatLike[];
  initialQuery?: string;
  onRefresh: () => void | Promise<void>;
};

const T = {
  ru: {
    search: "Поиск: имя, email или телефон",
    filters: { admin: "Нужно ваше действие", onboarding: "Заполняют профиль", approved: "Одобрены", closed: "Отклонены и заблокированные", all: "Все" },
    todo: "Что сделать вам",
    waiting: "Ждём от владельца",
    contacts: "Контакты",
    email: "Email",
    whatsapp: "WhatsApp",
    confirmed: "подтверждён",
    notConfirmed: "не подтверждён",
    writeWhatsApp: "Написать в WhatsApp",
    documents: "Документы",
    noDocuments: "Документы не загружены",
    open: "Открыть",
    uploaded: "Загружены",
    boats: "Лодки",
    noBoats: "Лодок пока нет",
    registered: "Зарегистрирован",
    language: "Язык",
    notes: "Заметки",
    rejection: "Причина отказа",
    decision: "Решение",
    empty: "Под этот фильтр владельцев нет.",
    technical: "Служебное редактирование: создать владельца, заменить или удалить документ",
    technicalHint: "Нужно редко. Обычная проверка делается кнопками в карточке выше.",
    languages: { ru: "русский", en: "английский", me: "черногорский", "sr-Latn-ME": "черногорский" } as Record<string, string>,
  },
  en: {
    search: "Search: name, e-mail or phone",
    filters: { admin: "Need your action", onboarding: "Filling in the profile", approved: "Approved", closed: "Rejected and blocked", all: "All" },
    todo: "Your to-do",
    waiting: "Waiting for the owner",
    contacts: "Contacts",
    email: "E-mail",
    whatsapp: "WhatsApp",
    confirmed: "confirmed",
    notConfirmed: "not confirmed",
    writeWhatsApp: "Message on WhatsApp",
    documents: "Documents",
    noDocuments: "No documents uploaded",
    open: "Open",
    uploaded: "Uploaded",
    boats: "Boats",
    noBoats: "No boats yet",
    registered: "Registered",
    language: "Language",
    notes: "Notes",
    rejection: "Rejection reason",
    decision: "Decision",
    empty: "No owners match this filter.",
    technical: "Technical editing: create an owner, replace or delete a document",
    technicalHint: "Rarely needed. The usual review is done with the buttons in the card above.",
    languages: { ru: "Russian", en: "English", me: "Montenegrin", "sr-Latn-ME": "Montenegrin" } as Record<string, string>,
  },
  me: {
    search: "Pretraga: ime, email ili telefon",
    filters: { admin: "Treba vaša radnja", onboarding: "Popunjavaju profil", approved: "Odobreni", closed: "Odbijeni i blokirani", all: "Svi" },
    todo: "Vi treba da uradite",
    waiting: "Čekamo od vlasnika",
    contacts: "Kontakti",
    email: "Email",
    whatsapp: "WhatsApp",
    confirmed: "potvrđen",
    notConfirmed: "nije potvrđen",
    writeWhatsApp: "Pisati na WhatsApp",
    documents: "Dokumenti",
    noDocuments: "Dokumenti nisu postavljeni",
    open: "Otvori",
    uploaded: "Postavljeni",
    boats: "Plovila",
    noBoats: "Još nema plovila",
    registered: "Registrovan",
    language: "Jezik",
    notes: "Bilješke",
    rejection: "Razlog odbijanja",
    decision: "Odluka",
    empty: "Nema vlasnika za ovaj filter.",
    technical: "Tehničko uređivanje: kreirati vlasnika, zamijeniti ili obrisati dokument",
    technicalHint: "Rijetko je potrebno. Uobičajena provjera se radi dugmadima u kartici iznad.",
    languages: { ru: "ruski", en: "engleski", me: "crnogorski", "sr-Latn-ME": "crnogorski" } as Record<string, string>,
  },
};

const FILTERS: OwnerFilter[] = ["admin", "onboarding", "approved", "closed", "all"];

export default function AdminOwnersSection({ lang: rawLang, owners, documentRows, boats, initialQuery, onRefresh }: Props) {
  const lang: AdminLang = rawLang === "ru" || rawLang === "me" ? rawLang : "en";
  const t = T[lang];
  const [query, setQuery] = useState(initialQuery ?? "");
  const [filter, setFilter] = useState<OwnerFilter>(initialQuery ? "all" : "admin");
  // After a decision the owner's card often leaves the current filter; the result (incl. "owner e-mailed")
  // stays visible here.
  const [notice, setNotice] = useState("");

  // Opened again from "Today" with another owner: show that owner (state follows the prop without an effect).
  const [seenQuery, setSeenQuery] = useState(initialQuery);
  if (initialQuery !== seenQuery) {
    setSeenQuery(initialQuery);
    if (initialQuery) {
      setQuery(initialQuery);
      setFilter("all");
    }
  }

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f, owners.filter((o) => ownerMatchesFilter(o, f)).length])) as Record<OwnerFilter, number>,
    [owners]
  );
  const visible = useMemo(() => {
    const rank = { red: 0, yellow: 1, green: 2, grey: 3 } as const;
    return owners
      .filter((o) => ownerMatchesFilter(o, filter) && ownerMatchesQuery(o, query))
      .sort((a, b) => rank[ownerTone(a)] - rank[ownerTone(b)]);
  }, [owners, filter, query]);

  return (
    <section className="owners">
      <div className="toolbar">
        <input type="search" value={query} placeholder={t.search} aria-label={t.search} onChange={(e) => setQuery(e.target.value)} />
        <div className="filters" role="tablist">
          {FILTERS.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
              {t.filters[f]} <span className="count">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      {notice ? (
        <p className="ownerNotice" role="status">
          {notice}
        </p>
      ) : null}

      {!visible.length ? <p className="muted">{t.empty}</p> : null}

      {visible.map((owner) => {
        const id = Number(owner.profile_id ?? owner.id);
        const tone = ownerTone(owner);
        const todo = ownerTodo(owner, lang);
        const docs = ownerDocuments(owner, lang);
        const ownBoats = ownerBoats(owner, boats);
        const waLink = owner.whatsapp_verified !== true ? ownerWhatsAppConfirmLink(owner.whatsapp_number, owner.preferred_language) : null;
        const langKey = typeof owner.preferred_language === "string" ? owner.preferred_language : "";
        return (
          <article key={`owner-${id}`} className={`card ${tone}`}>
            <header>
              <div>
                <h3>{ownerDisplayName(owner, lang)}</h3>
                <p className="muted">
                  {[owner.email, owner.phone].filter((v) => typeof v === "string" && v).join(" · ")}
                </p>
              </div>
              <span className={`status ${tone}`}>{ownerStatusText(owner.verification_status, lang)}</span>
            </header>

            {todo.admin.length ? (
              <div className="todo">
                <strong>{t.todo}:</strong>
                <ul>
                  {todo.admin.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {todo.owner.length ? (
              <p className="waiting">
                <strong>{t.waiting}:</strong> {todo.owner.join(", ")}
              </p>
            ) : null}

            <div className="grid">
              <div>
                <h4>{t.contacts}</h4>
                <p>
                  {t.email}: {owner.email_verified === true ? `✅ ${t.confirmed}` : `⏳ ${t.notConfirmed}`}
                </p>
                <p>
                  {t.whatsapp}: {owner.whatsapp_verified === true ? `✅ ${t.confirmed}` : `⏳ ${t.notConfirmed}`}
                  {typeof owner.whatsapp_number === "string" && owner.whatsapp_number ? ` · ${owner.whatsapp_number}` : ""}
                </p>
                {waLink ? (
                  <a className="link-button" href={waLink} target="_blank" rel="noopener noreferrer">
                    {t.writeWhatsApp}
                  </a>
                ) : null}
                <p className="muted small">
                  {t.registered}: {ownerDate(owner.created_at, lang)}
                  {langKey ? ` · ${t.language}: ${t.languages[langKey] ?? langKey}` : ""}
                </p>
              </div>

              <div>
                <h4>{t.documents}</h4>
                {docs.length ? (
                  <ul className="docs">
                    {docs.map((doc) => (
                      <li key={doc.id}>
                        <span>{doc.label}</span>
                        <a className="link-button" href={doc.href} target="_blank" rel="noreferrer">
                          {t.open}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">{t.noDocuments}</p>
                )}
                {docs.length ? (
                  <p className="muted small">
                    {t.uploaded}: {ownerDate(owner.documents_uploaded_at, lang)}
                  </p>
                ) : null}
              </div>

              <div>
                <h4>{t.boats}</h4>
                {ownBoats.length ? (
                  <ul className="plain">
                    {ownBoats.map((boat) => (
                      <li key={boat.documentId}>{boat.title}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">{t.noBoats}</p>
                )}
              </div>
            </div>

            {typeof owner.notes === "string" && owner.notes ? (
              <p className="small">
                <strong>{t.notes}:</strong> {owner.notes}
              </p>
            ) : null}
            {typeof owner.rejection_reason === "string" && owner.rejection_reason ? (
              <p className="small">
                <strong>{t.rejection}:</strong> {owner.rejection_reason}
              </p>
            ) : null}

            <div className="decision">
              <h4>{t.decision}</h4>
              <AdminModerationActions
                lang={rawLang}
                entityType="owner_profile"
                profileId={Number.isInteger(id) ? id : undefined}
                status={typeof owner.verification_status === "string" ? owner.verification_status : null}
                statusText={ownerStatusText(owner.verification_status, lang)}
                whatsappVerified={owner.whatsapp_verified === true ? true : owner.whatsapp_verified === false ? false : null}
                onComplete={async (message) => {
                  if (message) setNotice(`${ownerDisplayName(owner, lang)}: ${message}`);
                  await onRefresh();
                }}
              />
            </div>
          </article>
        );
      })}

      <details className="technical">
        <summary>{t.technical}</summary>
        <p className="muted">{t.technicalHint}</p>
        <AdminCrudManager lang={rawLang} entity="owner" dashboardRows={owners} onRefresh={onRefresh} />
        <AdminCrudManager lang={rawLang} entity="document" dashboardRows={documentRows} onRefresh={onRefresh} />
      </details>

      <style jsx>{`
        .owners {
          display: grid;
          gap: 14px;
        }
        .toolbar {
          display: grid;
          gap: 10px;
        }
        input {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          padding: 11px 12px;
          font: inherit;
          max-width: 520px;
        }
        .filters {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .filters button {
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 8px;
          background: transparent;
          color: rgba(246, 243, 237, 0.85);
          cursor: pointer;
          font: inherit;
          font-weight: 700;
          padding: 7px 11px;
        }
        .filters button.active {
          border-color: rgba(159, 216, 255, 0.4);
          background: rgba(159, 216, 255, 0.14);
          color: #dff3ff;
        }
        .count {
          display: inline-block;
          min-width: 20px;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.12);
          padding: 0 6px;
          font-size: 12px;
          text-align: center;
        }
        .card {
          border: 1px solid rgba(255, 255, 255, 0.13);
          border-left-width: 4px;
          border-radius: 10px;
          background: rgba(14, 18, 24, 0.92);
          padding: 16px 18px;
          display: grid;
          gap: 12px;
        }
        .card.red {
          border-left-color: #ff6b6b;
        }
        .card.yellow {
          border-left-color: #ffd27a;
        }
        .card.green {
          border-left-color: #6fdc8c;
        }
        .card.grey {
          border-left-color: rgba(255, 255, 255, 0.25);
        }
        header {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          align-items: flex-start;
        }
        h3 {
          margin: 0 0 2px;
          font-size: 20px;
        }
        h4 {
          margin: 0 0 6px;
          font-size: 14px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: rgba(246, 243, 237, 0.6);
        }
        p {
          margin: 0 0 4px;
        }
        .ownerNotice {
          margin: 0 0 12px;
          padding: 10px 14px;
          border: 1px solid rgba(74, 222, 128, 0.45);
          border-radius: 10px;
          background: rgba(74, 222, 128, 0.08);
        }
        .muted {
          color: rgba(246, 243, 237, 0.66);
        }
        .small {
          font-size: 14px;
        }
        .status {
          border-radius: 999px;
          padding: 4px 11px;
          font-size: 13px;
          font-weight: 800;
          white-space: nowrap;
        }
        .status.red {
          background: rgba(255, 107, 107, 0.18);
          color: #ffb3b3;
        }
        .status.yellow {
          background: rgba(255, 210, 122, 0.16);
          color: #ffe2a6;
        }
        .status.green {
          background: rgba(111, 220, 140, 0.16);
          color: #b8f0c8;
        }
        .status.grey {
          background: rgba(255, 255, 255, 0.1);
          color: rgba(246, 243, 237, 0.75);
        }
        .waiting {
          color: rgba(246, 243, 237, 0.75);
        }
        .todo {
          border-radius: 8px;
          background: rgba(255, 107, 107, 0.12);
          padding: 10px 12px;
        }
        .todo ul {
          margin: 4px 0 0;
          padding-left: 20px;
        }
        .grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 16px;
        }
        .docs,
        .plain {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 6px;
        }
        .docs li {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
        }
        .link-button {
          display: inline-block;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: white;
          color: #111;
          font-weight: 800;
          padding: 5px 11px;
          text-decoration: none;
        }
        .decision {
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          padding-top: 10px;
        }
        .technical {
          border: 1px dashed rgba(255, 255, 255, 0.18);
          border-radius: 10px;
          padding: 10px 14px;
        }
        .technical summary {
          cursor: pointer;
          font-weight: 700;
          color: rgba(246, 243, 237, 0.75);
        }
      `}</style>
    </section>
  );
}
