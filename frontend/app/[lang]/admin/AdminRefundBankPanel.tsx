"use client";

// Fee refund to a bank account (decisions 27.12.2026), inside the admin booking card:
//   "Ask for IBAN"   the guest gets a personal link (7 days, once); asking again replaces it;
//   "Show IBAN"      the account is fetched on demand, kept only in this panel's memory, hidden again
//                    after 2 minutes, and every showing is journaled by the CMS;
//   "Transfer done"  after the transfer from ORNOVA WELLNESS DOO: the refund is completed and the guest told.
import { useEffect, useState } from "react";
import { adminBookingErrorText, adminDateTime, adminMoney, type AdminBookingDetail, type AdminBookingsLang } from "@/lib/adminBookings";

type L = Record<AdminBookingsLang, string>;
const T: Record<string, L> = {
  title: { ru: "Возврат на банковский счёт (IBAN)", en: "Refund to a bank account (IBAN)", me: "Povrat na bankovni račun (IBAN)" },
  when: {
    ru: "Если вернуть сбор в Dodo нельзя (прошло больше 30 дней или Dodo отказал), запросите у гостя IBAN — ему придёт личная ссылка на 7 дней.",
    en: "If the fee cannot be refunded in Dodo (more than 30 days, or Dodo refused), ask the guest for the IBAN: a personal link for 7 days.",
    me: "Ako se naknada ne može vratiti u Dodo (prošlo više od 30 dana ili Dodo odbio), zatražite IBAN od gosta: lična veza na 7 dana.",
  },
  none: { ru: "IBAN ещё не запрашивали.", en: "No IBAN asked for yet.", me: "IBAN još nije tražen." },
  requested: { ru: "Ссылка отправлена, ждём гостя. Действует до", en: "Link sent, waiting for the guest. Valid until", me: "Veza poslata, čekamo gosta. Važi do" },
  expired: { ru: "Ссылка истекла, гость счёт не указал.", en: "The link expired; the guest gave no account.", me: "Veza je istekla; gost nije unio račun." },
  submitted: { ru: "Гость указал счёт, заканчивается на", en: "The guest gave an account ending in", me: "Gost je unio račun koji se završava na" },
  paid: { ru: "Перевод выполнен", en: "Transfer done", me: "Uplata izvršena" },
  cancelled: { ru: "Ссылка заменена новой.", en: "The link was replaced.", me: "Veza je zamijenjena." },
  erased: { ru: "Данные счёта уже удалены.", en: "The account data has been erased.", me: "Podaci računa su obrisani." },
  shownTimes: { ru: "Открывали", en: "Shown", me: "Prikazano" },
  ask: { ru: "Запросить IBAN", en: "Ask for IBAN", me: "Zatraži IBAN" },
  askAgain: { ru: "Запросить IBAN заново", en: "Ask for IBAN again", me: "Zatraži IBAN ponovo" },
  askWarn: {
    ru: "Гостю уйдёт письмо с новой ссылкой. Старая ссылка перестанет работать, а уже указанный счёт будет удалён.",
    en: "The guest gets an e-mail with a new link. The old link stops working and an account already given is erased.",
    me: "Gost dobija poruku sa novom vezom. Stara veza prestaje da radi, a već uneseni račun se briše.",
  },
  show: { ru: "Показать IBAN", en: "Show IBAN", me: "Prikaži IBAN" },
  hide: { ru: "Скрыть", en: "Hide", me: "Sakrij" },
  holder: { ru: "Владелец счёта", en: "Account holder", me: "Vlasnik računa" },
  amount: { ru: "Сумма перевода", en: "Amount to transfer", me: "Iznos uplate" },
  shownNote: {
    ru: "Показ записан в журнал. IBAN скроется через 2 минуты; не пересылайте его в мессенджеры.",
    en: "This showing is journaled. The IBAN hides in 2 minutes; do not forward it in messengers.",
    me: "Prikaz je zapisan u dnevnik. IBAN se skriva za 2 minuta; ne prosljeđujte ga u mesindžerima.",
  },
  paidBtn: { ru: "Перевод выполнен", en: "Transfer done", me: "Uplata izvršena" },
  paidWarn: {
    ru: "Нажимайте только после перевода из ORNOVA WELLNESS DOO. Гостю уйдёт письмо, возврат станет «завершён», счёт удалится через 30 дней.",
    en: "Press only after the transfer from ORNOVA WELLNESS DOO. The guest is told, the refund becomes completed, the account is erased in 30 days.",
    me: "Kliknite tek nakon uplate sa računa ORNOVA WELLNESS DOO. Gost dobija poruku, povrat postaje završen, račun se briše za 30 dana.",
  },
  reason: { ru: "Причина / номер платёжки (видно только админам)", en: "Reason / transfer reference (admins only)", me: "Razlog / broj naloga (samo admini)" },
  confirm: { ru: "Подтвердить", en: "Confirm", me: "Potvrdi" },
  back: { ru: "Отмена", en: "Cancel", me: "Otkaži" },
  short: { ru: "Напишите причину (не короче 3 символов).", en: "Write a reason (at least 3 characters).", me: "Napišite razlog (najmanje 3 znaka)." },
  ok: { ru: "Готово.", en: "Done.", me: "Gotovo." },
};

type Props = {
  lang: AdminBookingsLang;
  d: AdminBookingDetail;
  canAct: boolean;
  onChanged: () => Promise<unknown> | void;
};

export default function AdminRefundBankPanel({ lang, d, canAct, onChanged }: Props) {
  const t = (k: keyof typeof T) => T[k][lang];
  const rb = d.refundBank ?? null;
  const [form, setForm] = useState<null | "request" | "paid">(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [shown, setShown] = useState<{ holder: string; iban: string } | null>(null);

  // The account stays on screen for 2 minutes at most.
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 120_000);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!rb && !d.actions.requestIban) return null;

  const call = async (action: "request" | "reveal" | "paid") => {
    if (action !== "reveal" && reason.trim().length < 3) {
      setMessage({ ok: false, text: t("short") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/bookings/${d.id}/refund-bank`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "reveal" ? { action } : { action, reason: reason.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        setMessage({ ok: false, text: adminBookingErrorText(body?.code, lang) });
        return;
      }
      if (action === "reveal") {
        setShown({ holder: String(body.holder || ""), iban: String(body.iban || "") });
        await onChanged();
        return;
      }
      setForm(null);
      setReason("");
      setShown(null);
      setMessage({ ok: true, text: t("ok") });
      await onChanged();
    } catch {
      setMessage({ ok: false, text: adminBookingErrorText(null, lang) });
    } finally {
      setBusy(false);
    }
  };

  const status = !rb
    ? t("none")
    : rb.status === "requested"
      ? `${t("requested")} ${adminDateTime(rb.expiresAt, lang)}`
      : rb.status === "expired"
        ? t("expired")
        : rb.status === "submitted"
          ? `${t("submitted")} ${rb.ibanLast4 ?? "····"}`
          : rb.status === "paid"
            ? `${t("paid")}: ${adminDateTime(rb.paidAt, lang)} · ****${rb.ibanLast4 ?? ""}`
            : t("cancelled");

  return (
    <section className="refund-bank">
      <h4>{t("title")}</h4>
      {d.actions.requestIban && (!rb || rb.status !== "paid") ? <p className="muted">{t("when")}</p> : null}
      <p>
        {status}
        {rb && rb.revealedCount > 0 ? <span className="muted"> · {t("shownTimes")}: {rb.revealedCount}</span> : null}
        {rb?.dataErased ? <span className="muted"> · {t("erased")}</span> : null}
      </p>

      {shown ? (
        <div className="iban-box" role="status">
          <dl>
            <dt>{t("holder")}</dt>
            <dd>{shown.holder}</dd>
            <dt>IBAN</dt>
            <dd className="mono">{shown.iban}</dd>
            <dt>{t("amount")}</dt>
            <dd>{adminMoney(d.money.fee, d.money.currency)}</dd>
          </dl>
          <p className="muted">{t("shownNote")}</p>
          <button type="button" className="ghost" onClick={() => setShown(null)}>
            {t("hide")}
          </button>
        </div>
      ) : null}

      {canAct && !form ? (
        <div className="links">
          {d.actions.revealIban && !shown ? (
            <button type="button" onClick={() => void call("reveal")} disabled={busy}>
              {t("show")}
            </button>
          ) : null}
          {d.actions.markIbanPaid ? (
            <button type="button" onClick={() => setForm("paid")} disabled={busy}>
              {t("paidBtn")}
            </button>
          ) : null}
          {d.actions.requestIban ? (
            <button type="button" className="ghost" onClick={() => setForm("request")} disabled={busy}>
              {rb ? t("askAgain") : t("ask")}
            </button>
          ) : null}
        </div>
      ) : null}

      {canAct && form ? (
        <form
          className="action-form"
          onSubmit={(e) => {
            e.preventDefault();
            void call(form);
          }}
        >
          <strong>{form === "paid" ? t("paidBtn") : rb ? t("askAgain") : t("ask")}</strong>
          <p className="warn">{form === "paid" ? t("paidWarn") : t("askWarn")}</p>
          <label>
            {t("reason")}
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} required />
          </label>
          <div className="links">
            <button type="submit" disabled={busy}>
              {t("confirm")}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() => {
                setForm(null);
                setReason("");
              }}
            >
              {t("back")}
            </button>
          </div>
        </form>
      ) : null}

      {message ? <p className={message.ok ? "ok" : "bad"} role="status">{message.text}</p> : null}

      {/* The card's styles are scoped to its own file, so this block carries the same look itself. */}
      <style jsx>{`
        .refund-bank {
          min-width: 0;
          overflow-wrap: anywhere;
          color: #f6f3ed;
        }
        h4 {
          margin: 0 0 8px;
          font-size: 15px;
        }
        p {
          margin: 0 0 10px;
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
        .muted {
          color: rgba(246, 243, 237, 0.62);
        }
        .links {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 8px;
        }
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
        }
        button:disabled {
          opacity: 0.55;
        }
        .ghost {
          background: transparent;
          color: #f6f3ed;
        }
        .warn {
          color: #fecaca;
        }
        .ok {
          color: #86efac;
        }
        .bad {
          color: #fca5a5;
        }
        .action-form {
          display: grid;
          gap: 10px;
          max-width: 560px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 10px;
          padding: 12px;
          margin-bottom: 8px;
        }
        .action-form label {
          display: grid;
          gap: 6px;
        }
        textarea {
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: white;
          font: inherit;
          padding: 9px 11px;
        }
        .iban-box {
          border: 1px solid rgba(253, 230, 138, 0.5);
          border-radius: 10px;
          padding: 12px;
          margin: 8px 0;
          max-width: 560px;
        }
        .mono {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          letter-spacing: 1px;
          user-select: all;
        }
      `}</style>
    </section>
  );
}
