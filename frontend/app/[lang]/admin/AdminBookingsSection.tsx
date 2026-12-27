"use client";

// Admin "Requests and bookings" (decisions 23.12.2026): one list of all requests with filters and search,
// a card with dates, deadlines, money, contacts, journal and notifications, and three safe actions.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Lang } from "@/i18n";
import { bookingStatusLabel } from "@/lib/bookingStatusLabels";
import AdminRefundBankPanel from "./AdminRefundBankPanel";
import {
  ADMIN_BOOKING_FILTERS,
  ATTENTION_LABELS,
  FILTER_LABELS,
  actorLabel,
  adminBookingErrorText,
  adminDateTime,
  adminMoney,
  adminReasonOf,
  adminTripRange,
  attemptsText,
  eventReasonLabel,
  messageKindLabel,
  messageStatusLabel,
  timeLeft,
  validateAdminAction,
  type AdminActionInput,
  type AdminBookingDetail,
  type AdminBookingFilter,
  type AdminBookingRow,
  type AdminBookingsLang,
  type AdminBookingsList,
} from "@/lib/adminBookings";

// initialQuery: opened from "Today" with a request number; the list is searched across all groups.
type Props = { lang: Lang; canAct: boolean; initialQuery?: string };

const T = {
  ru: {
    title: "Заявки и брони",
    movedOut: "Заявка перешла в другую вкладку — карточка открыта, пока вы её не закроете.",
    statusLabel: "Статус",
    boatLabel: "Лодка и маршрут",
    intro: "Все заявки гостей. Красным — то, что требует действия админа сейчас. Время — Черногория.",
    search: "SH-номер, имя, email или телефон гостя",
    find: "Найти",
    reset: "Сбросить",
    refresh: "Обновить",
    loading: "Загрузка…",
    empty: "Здесь пусто.",
    emptyAttention: "Сейчас ничего не требует вашего внимания.",
    more: "Показать ещё",
    trip: "Поездка",
    created: "Создана",
    ownerDue: "Ответ владельца до",
    paymentDue: "Оплата до",
    opened: "Владелец открыл",
    notOpened: "не открывал",
    guest: "Гость",
    owner: "Владелец",
    money: "Деньги",
    toOwner: "Владельцу во время поездки",
    fee: "Сбор Sharmar",
    total: "Итого",
    refund: "Внешний возврат",
    refundStatus: { none: "не нужен", required: "нужен", completed: "завершён" } as Record<string, string>,
    refundHint: "Верните сбор в Dodo: Transactions → Payments → этот платёж → Refund. Когда Dodo подтвердит возврат, здесь само станет «завершён».",
    refundHintBank: {
      requested: "Ждём, когда гость укажет IBAN по ссылке из письма.",
      expired: "Ссылка для IBAN истекла — запросите IBAN заново (блок справа).",
      submitted: "Гость указал IBAN: переведите сбор из ORNOVA WELLNESS DOO и нажмите «Перевод выполнен» (блок справа).",
    } as Record<string, string>,
    contact: "Связаться с владельцем",
    call: "Позвонить",
    textForOwner: "Текст для владельца (подставится в мессенджер)",
    noPhone: "Телефон владельца не указан — только email.",
    tripCheck: "Подтверждение выхода",
    ownerAnswer: "Владелец",
    guestAnswer: "Гость",
    answers: { confirmed: "подтвердил", problem: "есть проблема", cancelled: "отменил" } as Record<string, string>,
    noAnswer: "нет ответа",
    problemNote: "Что написал владелец",
    journal: "Журнал",
    notifications: "Письма и push",
    attempts: "попыток",
    actions: "Действия админа",
    readOnly: "У этой сессии только просмотр: действия недоступны.",
    noActions: "Заявка закрыта — действий нет.",
    cancel: "Отменить заявку",
    extend: "Продлить срок ответа",
    contacted: "Связался с владельцем",
    reason: "Причина (видна только админам)",
    hours: "На сколько продлить",
    refundQuestion: "Сбор оплачен. Нужен возврат сбора гостю?",
    yes: "Да, нужен возврат",
    no: "Нет",
    confirm: "Подтвердить",
    back: "Отмена",
    cancelWarn: "Заявка будет отменена, время освободится, гостю и владельцу уйдут письма. Это нельзя отменить.",
    extendNote: "Новый срок не позже чем за 6 часов до поездки.",
    done: "Готово.",
    close: "Закрыть карточку",
    open: "Открыть",
    mode: { request: "запрос", instant: "мгновенная" } as Record<string, string>,
  },
  en: {
    title: "Requests and bookings",
    movedOut: "This booking moved to another tab — the card stays open until you close it.",
    statusLabel: "Status",
    boatLabel: "Boat and route",
    intro: "All guest requests. Red means the admin should act now. Times are Montenegro time.",
    search: "SH number, guest name, e-mail or phone",
    find: "Search",
    reset: "Reset",
    refresh: "Refresh",
    loading: "Loading…",
    empty: "Nothing here.",
    emptyAttention: "Nothing needs your attention right now.",
    more: "Show more",
    trip: "Trip",
    created: "Created",
    ownerDue: "Owner answers by",
    paymentDue: "Payment by",
    opened: "Owner opened",
    notOpened: "not opened",
    guest: "Guest",
    owner: "Owner",
    money: "Money",
    toOwner: "To the owner during the trip",
    fee: "Sharmar fee",
    total: "Total",
    refund: "External refund",
    refundStatus: { none: "not needed", required: "needed", completed: "completed" } as Record<string, string>,
    refundHint: "Refund the fee in Dodo: Transactions → Payments → this payment → Refund. Once Dodo confirms it, this turns to “completed” by itself.",
    refundHintBank: {
      requested: "Waiting for the guest to give the IBAN through the e-mail link.",
      expired: "The IBAN link expired — ask for the IBAN again (block on the right).",
      submitted: "The guest gave an IBAN: transfer the fee from ORNOVA WELLNESS DOO and press “Transfer done” (block on the right).",
    } as Record<string, string>,
    contact: "Contact the owner",
    call: "Call",
    textForOwner: "Text for the owner (filled into the messenger)",
    noPhone: "No owner phone — e-mail only.",
    tripCheck: "Trip confirmation",
    ownerAnswer: "Owner",
    guestAnswer: "Guest",
    answers: { confirmed: "confirmed", problem: "problem", cancelled: "cancelled" } as Record<string, string>,
    noAnswer: "no answer",
    problemNote: "What the owner wrote",
    journal: "Journal",
    notifications: "E-mails and push",
    attempts: "attempts",
    actions: "Admin actions",
    readOnly: "This session can only view: actions are not available.",
    noActions: "The request is closed — no actions.",
    cancel: "Cancel the request",
    extend: "Extend the owner deadline",
    contacted: "I contacted the owner",
    reason: "Reason (visible to admins only)",
    hours: "Extend by",
    refundQuestion: "The fee is paid. Does the guest need a fee refund?",
    yes: "Yes, refund needed",
    no: "No",
    confirm: "Confirm",
    back: "Back",
    cancelWarn: "The request will be cancelled, the time freed, and the guest and owner e-mailed. This cannot be undone.",
    extendNote: "The new deadline is never later than 6 hours before the trip.",
    done: "Done.",
    close: "Close the card",
    open: "Open",
    mode: { request: "request", instant: "instant" } as Record<string, string>,
  },
  me: {
    title: "Zahtjevi i rezervacije",
    movedOut: "Zahtjev je prešao u drugu karticu — kartica ostaje otvorena dok je ne zatvorite.",
    statusLabel: "Status",
    boatLabel: "Plovilo i ruta",
    intro: "Svi zahtjevi gostiju. Crveno — ono što admin treba da uradi sada. Vrijeme je crnogorsko.",
    search: "SH broj, ime, email ili telefon gosta",
    find: "Traži",
    reset: "Poništi",
    refresh: "Osvježi",
    loading: "Učitavanje…",
    empty: "Ovdje nema ništa.",
    emptyAttention: "Trenutno ništa ne traži vašu pažnju.",
    more: "Prikaži još",
    trip: "Vožnja",
    created: "Kreiran",
    ownerDue: "Vlasnik odgovara do",
    paymentDue: "Plaćanje do",
    opened: "Vlasnik otvorio",
    notOpened: "nije otvorio",
    guest: "Gost",
    owner: "Vlasnik",
    money: "Novac",
    toOwner: "Vlasniku tokom vožnje",
    fee: "Sharmar naknada",
    total: "Ukupno",
    refund: "Spoljni povrat",
    refundStatus: { none: "nije potreban", required: "potreban", completed: "završen" } as Record<string, string>,
    refundHint: "Vratite naknadu u Dodo: Transactions → Payments → ovo plaćanje → Refund. Kada Dodo potvrdi povrat, ovdje će samo pisati „završen”.",
    refundHintBank: {
      requested: "Čekamo da gost unese IBAN preko veze iz poruke.",
      expired: "Veza za IBAN je istekla — zatražite IBAN ponovo (blok desno).",
      submitted: "Gost je unio IBAN: uplatite naknadu sa računa ORNOVA WELLNESS DOO i kliknite „Uplata izvršena” (blok desno).",
    } as Record<string, string>,
    contact: "Kontaktirajte vlasnika",
    call: "Pozovi",
    textForOwner: "Tekst za vlasnika (upisuje se u mesindžer)",
    noPhone: "Telefon vlasnika nije naveden — samo email.",
    tripCheck: "Potvrda polaska",
    ownerAnswer: "Vlasnik",
    guestAnswer: "Gost",
    answers: { confirmed: "potvrdio", problem: "problem", cancelled: "otkazao" } as Record<string, string>,
    noAnswer: "nema odgovora",
    problemNote: "Šta je vlasnik napisao",
    journal: "Dnevnik",
    notifications: "Mejlovi i push",
    attempts: "pokušaja",
    actions: "Radnje admina",
    readOnly: "Ova sesija samo pregleda: radnje nisu dostupne.",
    noActions: "Zahtjev je zatvoren — nema radnji.",
    cancel: "Otkaži zahtjev",
    extend: "Produži rok vlasnika",
    contacted: "Kontaktirao sam vlasnika",
    reason: "Razlog (vide ga samo admini)",
    hours: "Produži za",
    refundQuestion: "Naknada je plaćena. Treba li gostu povrat naknade?",
    yes: "Da, potreban povrat",
    no: "Ne",
    confirm: "Potvrdi",
    back: "Nazad",
    cancelWarn: "Zahtjev će biti otkazan, termin oslobođen, gost i vlasnik dobijaju mejl. Ovo se ne može poništiti.",
    extendNote: "Novi rok nikad kasnije od 6 sati prije vožnje.",
    done: "Gotovo.",
    close: "Zatvori karticu",
    open: "Otvori",
    mode: { request: "zahtjev", instant: "odmah" } as Record<string, string>,
  },
} as const;

type Pending = { kind: "cancel" | "extend_deadline" | "contacted_owner"; reason: string; hours: 6 | 12 | 24; refund: boolean | null };

const PAGE = 50;

export default function AdminBookingsSection({ lang: rawLang, canAct, initialQuery }: Props) {
  const lang: AdminBookingsLang = rawLang === "ru" || rawLang === "me" ? rawLang : "en";
  const t = T[lang];
  const [filter, setFilter] = useState<AdminBookingFilter>(initialQuery ? "all" : "attention");
  const [query, setQuery] = useState(initialQuery ?? "");
  const [appliedQuery, setAppliedQuery] = useState(initialQuery ?? "");

  // Opened again from "Today" with another request: search for it (state follows the prop without an effect).
  const [seenQuery, setSeenQuery] = useState(initialQuery);
  if (initialQuery !== seenQuery) {
    setSeenQuery(initialQuery);
    if (initialQuery) {
      setFilter("all");
      setQuery(initialQuery);
      setAppliedQuery(initialQuery);
    }
  }
  const [list, setList] = useState<AdminBookingsList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ booking: AdminBookingDetail; now: string } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(
    async (opts: { append?: boolean } = {}) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ filter, limit: String(PAGE), offset: String(opts.append && list ? list.items.length : 0) });
        if (appliedQuery) params.set("q", appliedQuery);
        const res = await fetch(`/api/admin/bookings?${params.toString()}`, { cache: "no-store" });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.ok) {
          setError(adminBookingErrorText(body?.code, lang));
          return;
        }
        const next = body as AdminBookingsList;
        setList((prev) => (opts.append && prev ? { ...next, items: [...prev.items, ...next.items] } : next));
      } catch {
        setError(adminBookingErrorText(null, lang));
      } finally {
        setLoading(false);
      }
    },
    // list is read only for "append"; reloading on its change would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, appliedQuery, lang]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const loadDetail = useCallback(
    async (id: number) => {
      setDetailLoading(true);
      try {
        const res = await fetch(`/api/admin/bookings/${id}`, { cache: "no-store" });
        const body = await res.json().catch(() => null);
        if (res.ok && body?.ok) setDetail({ booking: body.booking as AdminBookingDetail, now: String(body.now) });
        else setActionMessage({ ok: false, text: adminBookingErrorText(body?.code, lang) });
      } catch {
        setActionMessage({ ok: false, text: adminBookingErrorText(null, lang) });
      } finally {
        setDetailLoading(false);
      }
    },
    [lang]
  );

  const toggle = (id: number) => {
    setPending(null);
    setActionMessage(null);
    if (openId === id) {
      setOpenId(null);
      setDetail(null);
      return;
    }
    setOpenId(id);
    setDetail(null);
    void loadDetail(id);
  };

  const submitAction = async () => {
    if (!pending || !detail) return;
    const b = detail.booking;
    const input: AdminActionInput =
      pending.kind === "cancel"
        ? { action: "cancel", reason: pending.reason, ...(b.actions.refundChoiceRequired && pending.refund !== null ? { refund_needed: pending.refund } : {}) }
        : pending.kind === "extend_deadline"
          ? { action: "extend_deadline", reason: pending.reason, hours: pending.hours }
          : { action: "contacted_owner", reason: pending.reason };
    const invalid = validateAdminAction(input, b.actions.refundChoiceRequired);
    if (invalid) {
      setActionMessage({ ok: false, text: adminBookingErrorText(invalid, lang) });
      return;
    }
    setActionBusy(true);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/admin/bookings/${b.id}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setActionMessage({ ok: false, text: adminBookingErrorText(body?.code, lang) });
        return;
      }
      setPending(null);
      setActionMessage({ ok: true, text: t.done });
      await Promise.all([loadDetail(b.id), load()]);
    } catch {
      setActionMessage({ ok: false, text: adminBookingErrorText(null, lang) });
    } finally {
      setActionBusy(false);
    }
  };

  const nowIso = list?.now ?? new Date().toISOString();
  const items = list?.items ?? [];
  const canLoadMore = list ? items.length < list.total : false;

  const deadline = (r: AdminBookingRow) => {
    if (r.status === "pending_owner" && r.ownerResponseDueAt) return `${t.ownerDue} ${adminDateTime(r.ownerResponseDueAt, lang)} (${timeLeft(r.ownerResponseDueAt, nowIso, lang)})`;
    if ((r.status === "awaiting_payment" || r.status === "approved_awaiting_payment") && r.paymentDueAt) {
      return `${t.paymentDue} ${adminDateTime(r.paymentDueAt, lang)} (${timeLeft(r.paymentDueAt, nowIso, lang)})`;
    }
    return null;
  };

  const tabs = useMemo(() => ADMIN_BOOKING_FILTERS, []);
  // After an action the booking may leave this tab (e.g. cancelled): its card stays open on top
  // until the admin closes it, so the result and the journal stay visible.
  const pinned = openId !== null && detail && detail.booking.id === openId && !items.some((r) => r.id === openId) ? detail : null;

  return (
    <section className="bookings">
      <header className="bookings-head">
        <div>
          <h2>{t.title}</h2>
          <p className="muted">{t.intro}</p>
        </div>
        <button type="button" className="ghost" onClick={() => void load()} disabled={loading}>
          {t.refresh}
        </button>
      </header>

      <div className="tabs" role="tablist">
        {tabs.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className={`tab ${filter === f ? "active" : ""} ${f === "attention" && (list?.counts.attention ?? 0) > 0 ? "alert" : ""}`}
            onClick={() => {
              setFilter(f);
              setOpenId(null);
              setDetail(null);
            }}
          >
            {FILTER_LABELS[f][lang]} <b>{list ? list.counts[f] : "·"}</b>
          </button>
        ))}
      </div>

      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          const q = query.trim();
          setAppliedQuery(q);
          // A request number or a guest is searched across every group, not only the open tab.
          if (q) setFilter("all");
          setOpenId(null);
          setDetail(null);
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} maxLength={100} />
        <button type="submit">{t.find}</button>
        {appliedQuery ? (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setQuery("");
              setAppliedQuery("");
            }}
          >
            {t.reset}
          </button>
        ) : null}
      </form>

      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading && !list ? <p className="muted">{t.loading}</p> : null}
      {list && !items.length ? <p className="muted">{filter === "attention" && !appliedQuery ? t.emptyAttention : t.empty}</p> : null}

      {pinned ? (
        <div className="row open pinned">
          <div className="row-main static">
            <span className="ref">{pinned.booking.reference}</span>
            <span className={`status g-${pinned.booking.group}`}>{bookingStatusLabel(lang, pinned.booking.status)}</span>
            <span className="what">{t.movedOut}</span>
          </div>
          <div className="card">
            <BookingCard
              t={t}
              lang={lang}
              d={pinned.booking}
              now={pinned.now}
              canAct={canAct}
              pending={pending}
              setPending={setPending}
              busy={actionBusy}
              onSubmit={() => void submitAction()}
              message={actionMessage}
              onClose={() => toggle(pinned.booking.id)}
              onChanged={() => Promise.all([loadDetail(pinned.booking.id), load()])}
            />
          </div>
        </div>
      ) : null}

      <ul className="rows">
        {items.map((r) => {
          const isOpen = openId === r.id;
          const dl = deadline(r);
          return (
            <li key={r.id} className={`row ${r.attention.length ? "red" : ""} ${isOpen ? "open" : ""}`}>
              <button type="button" className="row-main" onClick={() => toggle(r.id)} aria-expanded={isOpen}>
                <span className="ref">{r.reference}</span>
                <span className={`status g-${r.group}`}>{bookingStatusLabel(lang, r.status)}</span>
                <span className="what">
                  {[r.boatTitle, r.routeTitle].filter(Boolean).join(" · ") || "—"} · {adminTripRange(r.tripStart, r.tripEnd, lang)}
                </span>
                <span className="who">
                  {r.guest.name || "—"} · {adminMoney(r.money.total, r.money.currency)}
                </span>
                {dl ? <span className="due">{dl}</span> : null}
                {r.attention.length ? (
                  <span className="chips">
                    {r.attention.map((a) => (
                      <span key={a} className="chip">
                        {ATTENTION_LABELS[a][lang]}
                      </span>
                    ))}
                  </span>
                ) : null}
              </button>

              {isOpen ? (
                <div className="card">
                  {detailLoading && !detail ? <p className="muted">{t.loading}</p> : null}
                  {detail && detail.booking.id === r.id ? (
                    <BookingCard
                      t={t}
                      lang={lang}
                      d={detail.booking}
                      now={detail.now}
                      canAct={canAct}
                      pending={pending}
                      setPending={setPending}
                      busy={actionBusy}
                      onSubmit={() => void submitAction()}
                      message={actionMessage}
                      onClose={() => toggle(r.id)}
                      onChanged={() => Promise.all([loadDetail(r.id), load()])}
                    />
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {canLoadMore ? (
        <button type="button" className="ghost" onClick={() => void load({ append: true })} disabled={loading}>
          {t.more}
        </button>
      ) : null}

      <style jsx>{`
        .bookings {
          display: grid;
          gap: 14px;
          color: #f6f3ed;
        }
        .bookings-head {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          align-items: flex-start;
        }
        h2 {
          margin: 0 0 6px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.7);
          margin: 0;
        }
        .error {
          border: 1px solid #f87171;
          border-radius: 8px;
          background: rgba(248, 113, 113, 0.12);
          padding: 10px 12px;
          margin: 0;
        }
        button {
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: white;
          color: #111;
          cursor: pointer;
          font: inherit;
          font-weight: 800;
          padding: 9px 13px;
        }
        button:disabled {
          opacity: 0.55;
          cursor: default;
        }
        .ghost {
          background: transparent;
          color: #f6f3ed;
        }
        .tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .tab {
          background: rgba(255, 255, 255, 0.05);
          color: #f6f3ed;
          font-weight: 700;
        }
        .tab b {
          margin-left: 6px;
          font-weight: 900;
        }
        .tab.active {
          border-color: rgba(159, 216, 255, 0.6);
          background: rgba(159, 216, 255, 0.18);
        }
        .tab.alert {
          border-color: #f87171;
          color: #fecaca;
        }
        .tab.alert.active {
          background: rgba(248, 113, 113, 0.22);
        }
        .search {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .search input {
          flex: 1 1 280px;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 10px 12px;
        }
        .rows {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 8px;
        }
        .row {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 10px;
          background: rgba(14, 18, 24, 0.92);
        }
        .row.red {
          border-color: #f87171;
          box-shadow: inset 4px 0 0 #f87171;
        }
        .row.open {
          border-color: rgba(159, 216, 255, 0.6);
        }
        .pinned {
          margin-bottom: 4px;
        }
        .row-main.static {
          cursor: default;
        }
        .row-main {
          width: 100%;
          display: grid;
          grid-template-columns: auto auto 1fr;
          gap: 6px 14px;
          align-items: baseline;
          text-align: left;
          background: transparent;
          color: #f6f3ed;
          border: 0;
          font-weight: 500;
          padding: 12px 14px;
        }
        .ref {
          font-weight: 900;
          letter-spacing: 0.02em;
        }
        .status {
          font-weight: 800;
        }
        .g-awaiting_owner,
        .g-awaiting_payment {
          color: #fde68a;
        }
        .g-confirmed {
          color: #86efac;
        }
        .g-closed,
        .g-other {
          color: rgba(246, 243, 237, 0.6);
        }
        .what {
          color: #f6f3ed;
        }
        .who,
        .due {
          grid-column: 1 / -1;
          color: rgba(246, 243, 237, 0.78);
        }
        .chips {
          grid-column: 1 / -1;
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .chip {
          border: 1px solid #f87171;
          border-radius: 999px;
          background: rgba(248, 113, 113, 0.16);
          color: #fecaca;
          font-size: 13px;
          font-weight: 800;
          padding: 3px 10px;
        }
        .card {
          border-top: 1px solid rgba(255, 255, 255, 0.1);
          padding: 14px;
        }
        @media (max-width: 720px) {
          .row-main {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  );
}

type CardProps = {
  t: (typeof T)[AdminBookingsLang];
  lang: AdminBookingsLang;
  d: AdminBookingDetail;
  now: string;
  canAct: boolean;
  pending: Pending | null;
  setPending: (p: Pending | null) => void;
  busy: boolean;
  onSubmit: () => void;
  message: { ok: boolean; text: string } | null;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
};

function BookingCard({ t, lang, d, now, canAct, pending, setPending, busy, onSubmit, message, onClose, onChanged }: CardProps) {
  const anyAction = d.actions.cancel || d.actions.extendDeadline || d.actions.contactedOwner;
  const start = (kind: Pending["kind"]) => setPending({ kind, reason: "", hours: 12, refund: null });
  return (
    <div className="grid">
      <section>
        <h4>{t.trip}</h4>
        <dl>
          <dt>{t.statusLabel}</dt>
          <dd>
            {bookingStatusLabel(lang, d.status)}
            {d.bookingMode ? ` · ${t.mode[d.bookingMode] ?? d.bookingMode}` : ""}
          </dd>
          <dt>{t.boatLabel}</dt>
          <dd>{[d.boatTitle, d.routeTitle].filter(Boolean).join(" · ") || "—"}</dd>
          <dt>{t.trip}</dt>
          <dd>{adminTripRange(d.tripStart, d.tripEnd, lang)}</dd>
          <dt>{t.created}</dt>
          <dd>{adminDateTime(d.createdAt, lang)}</dd>
          <dt>{t.opened}</dt>
          <dd>{d.viewedAt ? adminDateTime(d.viewedAt, lang) : t.notOpened}</dd>
          {d.ownerResponseDueAt ? (
            <>
              <dt>{t.ownerDue}</dt>
              <dd>
                {adminDateTime(d.ownerResponseDueAt, lang)} {d.status === "pending_owner" ? `(${timeLeft(d.ownerResponseDueAt, now, lang)})` : ""}
              </dd>
            </>
          ) : null}
          {d.paymentDueAt ? (
            <>
              <dt>{t.paymentDue}</dt>
              <dd>{adminDateTime(d.paymentDueAt, lang)}</dd>
            </>
          ) : null}
        </dl>
        {d.attention.length ? (
          <p className="chips">
            {d.attention.map((a) => (
              <span key={a} className="chip">
                {ATTENTION_LABELS[a][lang]}
              </span>
            ))}
          </p>
        ) : null}
      </section>

      <section>
        <h4>{t.money}</h4>
        <dl>
          <dt>{t.toOwner}</dt>
          <dd>{adminMoney(d.money.ownerAmount, d.money.currency)}</dd>
          <dt>{t.fee}</dt>
          <dd>{adminMoney(d.money.fee, d.money.currency)}</dd>
          <dt>{t.total}</dt>
          <dd>{adminMoney(d.money.total, d.money.currency)}</dd>
          <dt>{t.refund}</dt>
          <dd>
            {t.refundStatus[d.externalRefundStatus] ?? d.externalRefundStatus}
            {d.externalRefundStatus === "required" ? (
              <span className="hint">{(d.refundBank && t.refundHintBank[d.refundBank.status]) || t.refundHint}</span>
            ) : null}
          </dd>
        </dl>
        <h4>{t.guest}</h4>
        <p>
          {d.guest.name || "—"}
          <br />
          {d.guest.phone ? <a href={`tel:${d.guest.phone.replace(/[^\d+]/g, "")}`}>{d.guest.phone}</a> : "—"}
          {d.guest.email ? (
            <>
              <br />
              <a href={`mailto:${d.guest.email}`}>{d.guest.email}</a>
            </>
          ) : null}
          <br />
          <span className="muted">{d.guest.language.toUpperCase()}</span>
        </p>
      </section>

      <section>
        <h4>{t.owner}</h4>
        <p>
          {d.owner.name || "—"} <span className="muted">{d.owner.language.toUpperCase()}</span>
          {d.owner.email ? (
            <>
              <br />
              <a href={`mailto:${d.owner.email}`}>{d.owner.email}</a>
            </>
          ) : null}
        </p>
        <h4>{t.contact}</h4>
        <div className="links">
          {d.contact.whatsappUrl ? (
            <a className="btn" href={d.contact.whatsappUrl} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          ) : null}
          {d.contact.viberUrl ? (
            <a className="btn" href={d.contact.viberUrl}>
              Viber
            </a>
          ) : null}
          {d.contact.phone ? (
            <a className="btn" href={`tel:${d.contact.phone.replace(/[^\d+]/g, "")}`}>
              {t.call}: {d.contact.phone}
            </a>
          ) : null}
        </div>
        {!d.contact.phone ? <p className="muted">{t.noPhone}</p> : null}
        {d.contact.text ? (
          <details>
            <summary>{t.textForOwner}</summary>
            <p className="quote">{d.contact.text}</p>
          </details>
        ) : null}
      </section>

      {d.tripConfirmation.ownerResponse || d.tripConfirmation.guestResponse || d.status === "confirmed" ? (
        <section>
          <h4>{t.tripCheck}</h4>
          <dl>
            <dt>{t.ownerAnswer}</dt>
            <dd>{d.tripConfirmation.ownerResponse ? t.answers[d.tripConfirmation.ownerResponse] ?? d.tripConfirmation.ownerResponse : t.noAnswer}</dd>
            <dt>{t.guestAnswer}</dt>
            <dd>{d.tripConfirmation.guestResponse ? t.answers[d.tripConfirmation.guestResponse] ?? d.tripConfirmation.guestResponse : t.noAnswer}</dd>
            {d.tripConfirmation.ownerProblemNote ? (
              <>
                <dt>{t.problemNote}</dt>
                <dd className="quote">{d.tripConfirmation.ownerProblemNote}</dd>
              </>
            ) : null}
          </dl>
        </section>
      ) : null}

      <AdminRefundBankPanel lang={lang} d={d} canAct={canAct} onChanged={onChanged} />

      <section className="wide">
        <h4>{t.actions}</h4>
        {!canAct ? <p className="muted">{t.readOnly}</p> : !anyAction ? <p className="muted">{t.noActions}</p> : null}
        {canAct && anyAction && !pending ? (
          <div className="links">
            {d.actions.contactedOwner ? (
              <button type="button" onClick={() => start("contacted_owner")}>
                {t.contacted}
              </button>
            ) : null}
            {d.actions.extendDeadline ? (
              <button type="button" onClick={() => start("extend_deadline")}>
                {t.extend}
              </button>
            ) : null}
            {d.actions.cancel ? (
              <button type="button" className="danger" onClick={() => start("cancel")}>
                {t.cancel}
              </button>
            ) : null}
          </div>
        ) : null}
        {canAct && pending ? (
          <form
            className="action-form"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <strong>{pending.kind === "cancel" ? t.cancel : pending.kind === "extend_deadline" ? t.extend : t.contacted}</strong>
            {pending.kind === "cancel" ? <p className="warn">{t.cancelWarn}</p> : null}
            {pending.kind === "extend_deadline" ? (
              <label>
                {t.hours}
                <select value={pending.hours} onChange={(e) => setPending({ ...pending, hours: Number(e.target.value) as 6 | 12 | 24 })}>
                  <option value={6}>6 h</option>
                  <option value={12}>12 h</option>
                  <option value={24}>24 h</option>
                </select>
                <span className="muted">{t.extendNote}</span>
              </label>
            ) : null}
            {pending.kind === "cancel" && d.actions.refundChoiceRequired ? (
              <fieldset>
                <legend>{t.refundQuestion}</legend>
                <label>
                  <input type="radio" name="refund" checked={pending.refund === true} onChange={() => setPending({ ...pending, refund: true })} /> {t.yes}
                </label>
                <label>
                  <input type="radio" name="refund" checked={pending.refund === false} onChange={() => setPending({ ...pending, refund: false })} /> {t.no}
                </label>
              </fieldset>
            ) : null}
            <label>
              {t.reason}
              <textarea value={pending.reason} onChange={(e) => setPending({ ...pending, reason: e.target.value })} rows={3} maxLength={500} required />
            </label>
            <div className="links">
              <button type="submit" className={pending.kind === "cancel" ? "danger" : ""} disabled={busy}>
                {t.confirm}
              </button>
              <button type="button" className="ghost" onClick={() => setPending(null)} disabled={busy}>
                {t.back}
              </button>
            </div>
          </form>
        ) : null}
        {message ? <p className={message.ok ? "ok" : "bad"} role="status">{message.text}</p> : null}
      </section>

      <section className="wide">
        <h4>{t.journal}</h4>
        <ol className="log">
          {d.events.map((e, i) => {
            const adminReason = adminReasonOf(e.details);
            return (
              <li key={i}>
                <span className="muted">{adminDateTime(e.at, lang)}</span> · {eventReasonLabel(e.reason, lang)} · {actorLabel(e.actor, lang)}
                {e.from !== e.to ? ` · ${e.from ? `${bookingStatusLabel(lang, e.from)} → ` : ""}${bookingStatusLabel(lang, e.to)}` : ""}
                {adminReason ? <span className="quote"> «{adminReason}»</span> : null}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="wide">
        <h4>{t.notifications}</h4>
        {d.messages.length ? (
          <ol className="log">
            {d.messages.map((m, i) => (
              <li key={i} className={m.status === "failed" ? "bad" : ""}>
                {messageKindLabel(m.kind, lang)} · {messageStatusLabel(m.status, lang)}
                {m.attempts ? ` · ${attemptsText(m.attempts, lang)}` : ""}
                {m.sentAt ? <span className="muted"> · {adminDateTime(m.sentAt, lang)}</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">—</p>
        )}
      </section>

      <div className="wide">
        <button type="button" className="ghost" onClick={onClose}>
          {t.close}
        </button>
      </div>

      <style jsx>{`
        .grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
          gap: 18px 28px;
          color: #f6f3ed;
        }
        .grid > section {
          min-width: 0;
          overflow-wrap: anywhere;
        }
        .wide {
          grid-column: 1 / -1;
        }
        h4 {
          margin: 0 0 8px;
          font-size: 15px;
        }
        dl {
          display: grid;
          gap: 2px;
          margin: 0 0 10px;
        }
        dt {
          color: rgba(246, 243, 237, 0.62);
          font-size: 13px;
        }
        dd {
          margin: 0 0 8px;
        }
        p {
          margin: 0 0 10px;
        }
        a {
          color: #9fd8ff;
        }
        .muted {
          color: rgba(246, 243, 237, 0.62);
        }
        .links {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 8px;
        }
        .btn,
        button {
          display: inline-block;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: white;
          color: #111;
          cursor: pointer;
          font: inherit;
          font-weight: 800;
          padding: 9px 13px;
          text-decoration: none;
        }
        button:disabled {
          opacity: 0.55;
        }
        .ghost {
          background: transparent;
          color: #f6f3ed;
        }
        .danger {
          background: #fecaca;
          border-color: #f87171;
          color: #7f1d1d;
        }
        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .chip {
          border: 1px solid #f87171;
          border-radius: 999px;
          background: rgba(248, 113, 113, 0.16);
          color: #fecaca;
          font-size: 13px;
          font-weight: 800;
          padding: 3px 10px;
        }
        .quote {
          color: #fde68a;
          white-space: pre-wrap;
        }
        .log {
          margin: 0;
          padding-left: 18px;
          display: grid;
          gap: 4px;
        }
        .bad {
          color: #fca5a5;
        }
        .ok {
          color: #86efac;
        }
        .warn {
          color: #fecaca;
        }
        .action-form {
          display: grid;
          gap: 10px;
          max-width: 560px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 10px;
          padding: 12px;
        }
        .action-form label {
          display: grid;
          gap: 6px;
        }
        fieldset {
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 8px;
          display: grid;
          gap: 6px;
        }
        .action-form fieldset label {
          display: flex;
          gap: 8px;
          align-items: center;
          cursor: pointer;
        }
        .action-form fieldset input[type="radio"] {
          width: auto;
          margin: 0;
          flex: 0 0 auto;
        }
        .hint {
          display: block;
          margin-top: 4px;
          color: #fde68a;
          font-size: 0.9em;
        }
        textarea,
        select {
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 9px 11px;
        }
        details summary {
          cursor: pointer;
          color: #9fd8ff;
        }
      `}</style>
    </div>
  );
}
