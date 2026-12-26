"use client";

// Admin: the boat's calendar and "Close time" (24.12.2026). The admin sees closed time (the owner's and his
// own) and guest requests/bookings for 60 days, closes whole days with a reason (repair, documents, a
// complaint) and opens only what he closed. Loaded when the block is opened, so the boat list stays fast.
import { useRef, useState } from "react";

import { OwnerAvailabilityCalendar } from "@/components/owner/OwnerAvailabilityCalendar";
import { customRange, montenegroDay } from "@/lib/adminReports";
import {
  GUEST_SLOT_LABELS,
  blackoutConflictText,
  blackoutErrorText,
  blackoutReasonText,
  closedByText,
  formatClosedPeriod,
  guestSlotLine,
  type BlackoutConflict,
  type OwnerGuestSlot,
} from "@/lib/ownerBlackouts";

type Lang = "ru" | "en" | "me";
type Blackout = { id: number; boat_id: number; start_utc: string; end_utc: string; reason?: string; closed_by?: string };
type Props = { lang: Lang; documentId: string; canAct: boolean; boatTitle?: string };

const T = {
  ru: {
    title: "Календарь и закрытое время",
    loading: "Загружаю календарь…",
    loadFailed: "Не удалось загрузить календарь. Закройте и откройте блок ещё раз.",
    next60: "Ближайшие 60 дней. Время — черногорское.",
    closeTitle: "Закрыть время",
    from: "С",
    to: "По (включительно)",
    reason: "Причина: её увидят владелец и журнал",
    reasonPlaceholder: "Например: ремонт двигателя, нет страховки, жалоба гостя",
    close: "Закрыть время",
    closing: "Закрываю…",
    closeHint: "Гости не смогут забронировать эти дни. Владелец увидит закрытие и причину, но снять его не сможет. До 400 дней за раз; чтобы убрать лодку совсем, используйте архив.",
    badDates: "Выберите обе даты; первая не позже второй.",
    closedOk: "Закрыто, запись в журнале:",
    closures: "Закрытое время",
    noClosures: "Закрытого времени нет.",
    open: "Открыть время",
    confirmOpen: "Точно открыть? Гости снова смогут бронировать",
    cancel: "Не открывать",
    openedOk: "Время открыто. Запись добавлена в журнал.",
    ownerOnly: "Закрыл владелец — открыть может только он",
    guests: "Заявки и брони гостей",
    noGuests: "Заявок и броней гостей нет.",
    refresh: "Обновить календарь",
  },
  en: {
    title: "Calendar and closed time",
    loading: "Loading the calendar…",
    loadFailed: "Could not load the calendar. Close and open this block again.",
    next60: "The next 60 days. Montenegro time.",
    closeTitle: "Close time",
    from: "From",
    to: "To (included)",
    reason: "Reason: the owner and the log will see it",
    reasonPlaceholder: "E.g. engine repair, no insurance, guest complaint",
    close: "Close time",
    closing: "Closing…",
    closeHint: "Guests cannot book these days. The owner sees the closure and the reason but cannot remove it. Up to 400 days at a time; to remove the boat entirely, archive it.",
    badDates: "Choose both dates; the first one not after the second.",
    closedOk: "Closed, added to the log:",
    closures: "Closed time",
    noClosures: "No closed time.",
    open: "Open time",
    confirmOpen: "Open it? Guests will be able to book again",
    cancel: "Keep closed",
    openedOk: "Time opened. Added to the log.",
    ownerOnly: "Closed by the owner — only the owner can open it",
    guests: "Guest requests and bookings",
    noGuests: "No guest requests or bookings.",
    refresh: "Refresh the calendar",
  },
  me: {
    title: "Kalendar i zatvoreno vrijeme",
    loading: "Učitavam kalendar…",
    loadFailed: "Kalendar nije učitan. Zatvorite i ponovo otvorite ovaj blok.",
    next60: "Narednih 60 dana. Crnogorsko vrijeme.",
    closeTitle: "Zatvori vrijeme",
    from: "Od",
    to: "Do (uključivo)",
    reason: "Razlog: vidjeće ga vlasnik i dnevnik",
    reasonPlaceholder: "Npr. popravka motora, nema osiguranja, žalba gosta",
    close: "Zatvori vrijeme",
    closing: "Zatvaram…",
    closeHint: "Gosti neće moći da rezervišu ove dane. Vlasnik vidi zatvaranje i razlog, ali ga ne može ukloniti. Do 400 dana odjednom; da potpuno uklonite plovilo, arhivirajte ga.",
    badDates: "Izaberite oba datuma; prvi ne poslije drugog.",
    closedOk: "Zatvoreno, dodato u dnevnik:",
    closures: "Zatvoreno vrijeme",
    noClosures: "Nema zatvorenog vremena.",
    open: "Otvori vrijeme",
    confirmOpen: "Otvoriti? Gosti će ponovo moći da rezervišu",
    cancel: "Ostavi zatvoreno",
    openedOk: "Vrijeme je otvoreno. Dodato u dnevnik.",
    ownerOnly: "Zatvorio vlasnik — otvoriti može samo on",
    guests: "Zahtjevi i rezervacije gostiju",
    noGuests: "Nema zahtjeva ni rezervacija gostiju.",
    refresh: "Osvježi kalendar",
  },
};

export default function AdminBoatCalendar({ lang, documentId, canAct, boatTitle }: Props) {
  const t = T[lang];
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [blackouts, setBlackouts] = useState<Blackout[]>([]);
  const [slots, setSlots] = useState<OwnerGuestSlot[]>([]);
  const [from, setFrom] = useState(() => montenegroDay(new Date()));
  const [to, setTo] = useState(() => montenegroDay(new Date()));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  // A double click sent the closure twice: the first closed the days, the second showed "already closed"
  // (seen on Preview 25.12.2026). The ref blocks a second send before the button re-renders as busy.
  const sending = useRef(false);

  async function load() {
    setLoading(true);
    setLoadFailed(false);
    try {
      const response = await fetch(`/api/admin/boats/${encodeURIComponent(documentId)}/calendar?lang=${lang}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) throw new Error("load_failed");
      setBlackouts(Array.isArray(body.blackouts) ? body.blackouts : []);
      setSlots(Array.isArray(body.guest_slots) ? body.guest_slots : []);
      setLoaded(true);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function closeTime() {
    setMessage(null);
    const range = customRange(from, to);
    if (!range || !range.from) {
      setMessage({ ok: false, text: t.badDates });
      return;
    }
    if (reason.trim().length < 3) {
      setMessage({ ok: false, text: blackoutErrorText("reason_required", lang) });
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/boats/${encodeURIComponent(documentId)}/closed-time`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ start_utc: range.from, end_utc: range.to, reason: reason.trim() }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setMessage({ ok: false, text: blackoutConflictText(body?.code, (body?.conflict ?? null) as BlackoutConflict | null, lang) });
        return;
      }
      setReason("");
      const today = montenegroDay(new Date());
      setFrom(today);
      setTo(today);
      setMessage({ ok: true, text: `${t.closedOk} ${formatClosedPeriod(body.blackout?.start_utc ?? range.from, body.blackout?.end_utc ?? range.to, lang)}` });
      await load();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function openTime(id: number) {
    if (sending.current) return;
    sending.current = true;
    setMessage(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/boats/${encodeURIComponent(documentId)}/closed-time/${id}/open`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setMessage({ ok: false, text: blackoutErrorText(body?.code, lang) });
        return;
      }
      setConfirmId(null);
      setMessage({ ok: true, text: t.openedOk });
      await load();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <details
      className="boat-calendar"
      onToggle={(event) => {
        // Fresh every time it is opened: a calendar loaded once could show old days (25.12.2026).
        if ((event.currentTarget as HTMLDetailsElement).open && !loading) void load();
      }}
    >
      <summary>
        {t.title}
        {boatTitle ? <span className="boat-name"> · {boatTitle}</span> : null}
      </summary>
      <div className="body">
        {loading && !loaded ? <p className="muted">{t.loading}</p> : null}
        {loadFailed ? <p className="bad">{t.loadFailed}</p> : null}
        {loaded ? (
          <>
            <div className="row">
              <p className="muted">{t.next60}</p>
              <button type="button" disabled={loading || busy} onClick={() => void load()}>
                {loading ? t.loading : t.refresh}
              </button>
            </div>
            <OwnerAvailabilityCalendar lang={lang} blackouts={blackouts} guestSlots={slots} days={60} />

            {canAct ? (
              <section className="close-form">
                <h5>{t.closeTitle}</h5>
                <div className="row">
                  <label>
                    {t.from}
                    <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                  </label>
                  <label>
                    {t.to}
                    <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                  </label>
                </div>
                <label className="wide">
                  {t.reason}
                  <input type="text" maxLength={300} value={reason} placeholder={t.reasonPlaceholder} onChange={(e) => setReason(e.target.value)} />
                </label>
                <div className="row">
                  <button type="button" className="primary" disabled={busy} onClick={() => void closeTime()}>
                    {busy ? t.closing : t.close}
                  </button>
                </div>
                <p className="muted small">{t.closeHint}</p>
              </section>
            ) : null}

            {message ? <p className={message.ok ? "good" : "bad"} role="status">{message.text}</p> : null}

            <section>
              <h5>{t.closures}</h5>
              {blackouts.length ? (
                <ul>
                  {blackouts.map((b) => (
                    <li key={b.id}>
                      <strong>{formatClosedPeriod(b.start_utc, b.end_utc, lang)}</strong>
                      <span className="muted">
                        {b.closed_by === "admin"
                          ? `${closedByText("admin", lang)}${b.reason ? `: ${b.reason}` : ""}`
                          : b.closed_by === "calendar"
                            ? closedByText("calendar", lang)
                            : `${blackoutReasonText(b.reason, lang)} · ${t.ownerOnly}`}
                      </span>
                      {b.closed_by === "admin" && canAct ? (
                        confirmId === b.id ? (
                          <span className="row">
                            <button type="button" className="danger" disabled={busy} onClick={() => void openTime(b.id)}>
                              {t.confirmOpen}
                            </button>
                            <button type="button" disabled={busy} onClick={() => setConfirmId(null)}>
                              {t.cancel}
                            </button>
                          </span>
                        ) : (
                          <span className="row">
                            <button type="button" disabled={busy} onClick={() => setConfirmId(b.id)}>
                              {t.open}
                            </button>
                          </span>
                        )
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{t.noClosures}</p>
              )}
            </section>

            <section>
              <h5>{t.guests}</h5>
              {slots.length ? (
                <ul>
                  {slots.map((s) => (
                    <li key={s.id}>
                      <strong>{GUEST_SLOT_LABELS[s.kind][lang]}</strong>
                      <span className="muted">{guestSlotLine(s, lang)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{t.noGuests}</p>
              )}
            </section>
          </>
        ) : null}
      </div>
      <style jsx>{`
        .boat-calendar {
          grid-column: 1 / -1;
          border: 1px solid rgba(159, 216, 255, 0.35);
          border-radius: 10px;
          background: rgba(159, 216, 255, 0.07);
        }
        summary {
          cursor: pointer;
          font-weight: 800;
          padding: 12px;
          color: #dff3ff;
        }
        summary {
          list-style: none;
        }
        summary::-webkit-details-marker {
          display: none;
        }
        summary::before {
          content: "▸ ";
          color: rgba(223, 243, 255, 0.8);
        }
        .boat-calendar[open] summary::before {
          content: "▾ ";
        }
        .boat-name {
          color: rgba(246, 243, 237, 0.75);
          font-weight: 700;
        }
        .body {
          display: grid;
          gap: 12px;
          padding: 0 12px 12px;
        }
        h5 {
          margin: 0 0 6px;
          font-size: 15px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.66);
          margin: 0;
        }
        .small {
          font-size: 13px;
        }
        .good {
          margin: 0;
          color: #b9f5cf;
          font-weight: 700;
        }
        .bad {
          margin: 0;
          border-left: 4px solid #ff8a80;
          border-radius: 8px;
          background: rgba(255, 138, 128, 0.1);
          color: #ffd6d1;
          font-weight: 700;
          padding: 8px 12px;
        }
        .close-form {
          display: grid;
          gap: 8px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 10px;
          padding: 12px;
        }
        .row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
        }
        label {
          display: grid;
          gap: 4px;
          font-size: 13px;
          color: rgba(246, 243, 237, 0.75);
        }
        label.wide {
          max-width: 640px;
        }
        input {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.04);
          color: inherit;
          font: inherit;
          padding: 7px 9px;
          color-scheme: dark;
        }
        button {
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 8px;
          background: transparent;
          color: rgba(246, 243, 237, 0.92);
          cursor: pointer;
          font: inherit;
          font-weight: 700;
          padding: 7px 12px;
        }
        button.primary {
          border-color: rgba(248, 113, 113, 0.5);
          background: rgba(239, 68, 68, 0.16);
          color: #fecaca;
        }
        button.danger {
          border-color: rgba(120, 220, 160, 0.45);
          background: rgba(120, 220, 160, 0.14);
          color: #d9ffe6;
        }
        button:disabled {
          opacity: 0.5;
          cursor: default;
        }
        ul {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 6px;
        }
        li {
          display: grid;
          gap: 4px;
          border-top: 1px solid rgba(255, 255, 255, 0.06);
          padding-top: 6px;
        }
      `}</style>
    </details>
  );
}
