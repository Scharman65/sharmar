"use client";

// Admin "Reports" (stage D, 24.12.2026): one page that answers "how did we do in this period":
// money, what happened to requests, which boats and owners work well, and a file for the accountant.
import { useCallback, useEffect, useRef, useState } from "react";

import {
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  PRESET_LABELS,
  REPORT_PRESETS,
  answerTimeText,
  customRange,
  euros,
  montenegroDay,
  ownerVerdict,
  percent,
  periodText,
  presetRange,
  reportCsv,
  reportFileName,
  type AdminReport,
  type ReportLang,
  type ReportPreset,
  type ReportRange,
} from "@/lib/adminReports";

type Props = { lang: ReportLang };

const T = {
  ru: {
    lead: "Деньги, заявки, лодки и владельцы за выбранный период. Время — черногорское.",
    from: "С",
    to: "По",
    show: "Показать",
    badDates: "Выберите обе даты; первая не позже второй.",
    download: "Скачать для Excel",
    downloadHint: "Файл со всеми заявками периода, без контактов гостей.",
    loading: "Считаю…",
    failed: "Не удалось загрузить отчёт. Нажмите «Показать» ещё раз.",
    empty: "За этот период нет ни заявок, ни оплат.",
    money: "Деньги",
    moneyBasis: "по дню, когда деньги пришли или ушли",
    income: "Доход Sharmar",
    incomeNote: "Сборы минус возвраты, до комиссии Dodo",
    feesPaid: "Сборы оплачены",
    refunded: "Возвращено гостям",
    ownersCash: "Владельцам наличными",
    ownersCashNote: "Остаток цены гость платит владельцу в день поездки",
    bookingsWord: (n: number) => `${n} ${plural(n, "бронь", "брони", "броней")}`,
    requests: "Заявки",
    requestsBasis: "по дню, когда гость отправил заявку",
    funnel: (total: number, bookings: number) =>
      `${total} ${plural(total, "заявка", "заявки", "заявок")} → ${bookings} ${plural(bookings, "бронь", "брони", "броней")} (${percent(bookings, total)})`,
    boats: "Лодки",
    boatCols: ["Лодка", "Заявки", "Брони", "Отмены", "Сумма поездок", "Сбор Sharmar"],
    owners: "Владельцы",
    ownerCols: ["Владелец", "Заявки", "Брони", "Ответил", "Обычно отвечает за", "Отказал", "Итог"],
    ownerHint: "«Ответил» — из заявок, где нужен ответ владельца. Время — середина: половина ответов быстрее.",
    noBoat: "Без лодки",
    noOwner: "Владелец не указан",
    refundsWaiting: (n: number) => `Ждут возврата гостям: ${n}. Их видно в «Заявки и брони».`,
    reviewPayments: (n: number) => `Оплат, которые нужно проверить вручную: ${n}.`,
    otherCurrencies: (c: string) => `Есть оплаты в другой валюте (${c}). Они не сложены с евро — смотрите файл для Excel.`,
    truncated: "Показаны первые 5000 заявок. Выберите период короче.",
  },
  en: {
    lead: "Money, requests, boats and owners for the chosen period. Montenegro time.",
    from: "From",
    to: "To",
    show: "Show",
    badDates: "Choose both dates; the first one not after the second.",
    download: "Download for Excel",
    downloadHint: "All requests of the period, without guest contacts.",
    loading: "Counting…",
    failed: "Could not load the report. Press “Show” again.",
    empty: "No requests or payments in this period.",
    money: "Money",
    moneyBasis: "by the day the money moved",
    income: "Sharmar income",
    incomeNote: "Fees minus refunds, before Dodo's commission",
    feesPaid: "Fees paid",
    refunded: "Refunded to guests",
    ownersCash: "Cash to owners",
    ownersCashNote: "The guest pays the rest to the owner on the trip day",
    bookingsWord: (n: number) => `${n} booking${n === 1 ? "" : "s"}`,
    requests: "Requests",
    requestsBasis: "by the day the guest sent the request",
    funnel: (total: number, bookings: number) =>
      `${total} request${total === 1 ? "" : "s"} → ${bookings} booking${bookings === 1 ? "" : "s"} (${percent(bookings, total)})`,
    boats: "Boats",
    boatCols: ["Boat", "Requests", "Bookings", "Cancelled", "Trips value", "Sharmar fee"],
    owners: "Owners",
    ownerCols: ["Owner", "Requests", "Bookings", "Answered", "Usually answers in", "Declined", "Summary"],
    ownerHint: "“Answered” counts requests that needed the owner. The time is the median: half of the answers are faster.",
    noBoat: "No boat",
    noOwner: "Owner unknown",
    refundsWaiting: (n: number) => `Refunds waiting: ${n}. See “Requests & bookings”.`,
    reviewPayments: (n: number) => `Payments to check by hand: ${n}.`,
    otherCurrencies: (c: string) => `Some payments are in another currency (${c}). They are not added to euros — see the Excel file.`,
    truncated: "Only the first 5000 requests are shown. Choose a shorter period.",
  },
  me: {
    lead: "Novac, zahtjevi, plovila i vlasnici za izabrani period. Crnogorsko vrijeme.",
    from: "Od",
    to: "Do",
    show: "Prikaži",
    badDates: "Izaberite oba datuma; prvi ne poslije drugog.",
    download: "Preuzmi za Excel",
    downloadHint: "Svi zahtjevi perioda, bez kontakata gostiju.",
    loading: "Računam…",
    failed: "Izvještaj nije učitan. Pritisnite „Prikaži” ponovo.",
    empty: "U ovom periodu nema zahtjeva ni plaćanja.",
    money: "Novac",
    moneyBasis: "po danu kada je novac stigao ili otišao",
    income: "Prihod Sharmar",
    incomeNote: "Naknade minus povraćaji, prije provizije Dodo",
    feesPaid: "Plaćene naknade",
    refunded: "Vraćeno gostima",
    ownersCash: "Gotovina vlasnicima",
    ownersCashNote: "Ostatak cijene gost plaća vlasniku na dan vožnje",
    bookingsWord: (n: number) => `${n} rezervacij${n === 1 ? "a" : "e"}`,
    requests: "Zahtjevi",
    requestsBasis: "po danu kada je gost poslao zahtjev",
    funnel: (total: number, bookings: number) => `${total} zahtjeva → ${bookings} rezervacija (${percent(bookings, total)})`,
    boats: "Plovila",
    boatCols: ["Plovilo", "Zahtjevi", "Rezervacije", "Otkazane", "Vrijednost vožnji", "Naknada Sharmar"],
    owners: "Vlasnici",
    ownerCols: ["Vlasnik", "Zahtjevi", "Rezervacije", "Odgovorio", "Obično odgovori za", "Odbio", "Ukupno"],
    ownerHint: "„Odgovorio” broji zahtjeve gdje je trebao odgovor vlasnika. Vrijeme je medijana: pola odgovora je brže.",
    noBoat: "Bez plovila",
    noOwner: "Vlasnik nepoznat",
    refundsWaiting: (n: number) => `Čekaju povraćaj: ${n}. Vidi „Zahtjevi i rezervacije”.`,
    reviewPayments: (n: number) => `Plaćanja za ručnu provjeru: ${n}.`,
    otherCurrencies: (c: string) => `Postoje plaćanja u drugoj valuti (${c}). Nisu sabrana sa eurima — pogledajte Excel fajl.`,
    truncated: "Prikazano je prvih 5000 zahtjeva. Izaberite kraći period.",
  },
};

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export default function AdminReportsSection({ lang }: Props) {
  const t = T[lang];
  const [preset, setPreset] = useState<ReportPreset>("this_month");
  const [range, setRange] = useState<ReportRange>(() => presetRange("this_month", new Date()));
  const [customFrom, setCustomFrom] = useState(() => montenegroDay(presetRange("this_month", new Date()).from as string));
  const [customTo, setCustomTo] = useState(() => montenegroDay(new Date()));
  const [customError, setCustomError] = useState(false);
  const [report, setReport] = useState<AdminReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(
    async (next: ReportRange) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setFailed(false);
      const params = new URLSearchParams({ to: next.to, lang });
      if (next.from) params.set("from", next.from);
      try {
        const response = await fetch(`/api/admin/reports?${params.toString()}`, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as AdminReport | null;
        if (controller.signal.aborted) return;
        if (!response.ok || !body?.ok) {
          setFailed(true);
          setReport(null);
        } else {
          setReport(body);
        }
      } catch {
        if (!controller.signal.aborted) {
          setFailed(true);
          setReport(null);
        }
      } finally {
        if (request.current === controller) setLoading(false);
      }
    },
    [lang]
  );

  useEffect(() => {
    void load(range);
    return () => request.current?.abort();
  }, [load, range]);

  const choose = (next: ReportPreset) => {
    setPreset(next);
    setCustomError(false);
    if (next !== "custom") setRange(presetRange(next, new Date()));
  };

  const showCustom = () => {
    const next = customRange(customFrom, customTo);
    setCustomError(!next);
    if (next) setRange(next);
  };

  const download = () => {
    if (!report) return;
    const blob = new Blob([reportCsv(report.rows, lang)], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = reportFileName(report.range);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(href);
  };

  const money = report?.money;
  const outcomes = report ? OUTCOME_ORDER.filter((o) => (report.requests.outcomes[o] ?? 0) > 0) : [];
  const empty = report !== null && report.rows.length === 0;

  return (
    <section className="reports">
      <p className="muted">{t.lead}</p>

      <div className="chips" role="group">
        {REPORT_PRESETS.map((p) => (
          <button key={p} type="button" className={preset === p ? "active" : ""} onClick={() => choose(p)}>
            {PRESET_LABELS[p][lang]}
          </button>
        ))}
      </div>

      {preset === "custom" ? (
        <div className="custom">
          <label>
            {t.from} <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
          </label>
          <label>
            {t.to} <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </label>
          <button type="button" onClick={showCustom}>{t.show}</button>
          {customError ? <span className="bad-text">{t.badDates}</span> : null}
        </div>
      ) : null}

      <div className="period">
        <strong>{periodText(report?.range ?? range, lang)}</strong>
        <span className="download">
          <button type="button" className="primary" disabled={!report || empty} onClick={download}>
            {t.download}
          </button>
        </span>
      </div>
      <p className="muted small hint">{t.downloadHint}</p>

      {loading && !report ? <p className="muted">{t.loading}</p> : null}
      {failed ? <p className="alert">{t.failed}</p> : null}

      {report ? (
        <div className={loading ? "body stale" : "body"} aria-busy={loading}>
          {report.refundsWaiting > 0 ? <p className="alert">{t.refundsWaiting(report.refundsWaiting)}</p> : null}
          {report.paymentsNeedingReview > 0 ? <p className="alert">{t.reviewPayments(report.paymentsNeedingReview)}</p> : null}
          {report.otherCurrencies.length ? <p className="alert">{t.otherCurrencies(report.otherCurrencies.join(", "))}</p> : null}
          {report.truncated ? <p className="alert">{t.truncated}</p> : null}

          {empty ? (
            <p className="muted">{t.empty}</p>
          ) : (
            <>
              <section className="block">
                <h3>
                  {t.money} <small>{t.moneyBasis}</small>
                </h3>
                <div className="tiles">
                  <div className="tile main">
                    <span>{t.income}</span>
                    <strong>{euros(money!.incomeCents, report.currency, lang)}</strong>
                    <small>{t.incomeNote}</small>
                  </div>
                  <div className="tile">
                    <span>{t.feesPaid}</span>
                    <strong>{euros(money!.feesPaid.cents, report.currency, lang)}</strong>
                    <small>{t.bookingsWord(money!.feesPaid.count)}</small>
                  </div>
                  <div className="tile">
                    <span>{t.refunded}</span>
                    <strong>{euros(money!.refunded.cents, report.currency, lang)}</strong>
                    <small>{t.bookingsWord(money!.refunded.count)}</small>
                  </div>
                  <div className="tile">
                    <span>{t.ownersCash}</span>
                    <strong>{euros(money!.ownersCashCents, report.currency, lang)}</strong>
                    <small>{t.ownersCashNote}</small>
                  </div>
                </div>
              </section>

              <section className="block">
                <h3>
                  {t.requests} <small>{t.requestsBasis}</small>
                </h3>
                <p className="funnel">{t.funnel(report.requests.total, report.requests.bookings)}</p>
                {outcomes.length ? (
                  <ul className="outcomes">
                    {outcomes.map((o) => (
                      <li key={o} className={OUTCOME_LABELS[o].tone}>
                        <span>{OUTCOME_LABELS[o][lang]}</span>
                        <strong>{report.requests.outcomes[o]}</strong>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>

              {report.boats.length ? (
                <section className="block">
                  <h3>{t.boats}</h3>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>{t.boatCols.map((c) => <th key={c}>{c}</th>)}</tr>
                      </thead>
                      <tbody>
                        {report.boats.map((b) => (
                          <tr key={b.documentId ?? "none"}>
                            <td>
                              <strong>{b.title || t.noBoat}</strong>
                              <small>{[b.ownerName, b.marina].filter(Boolean).join(" · ")}</small>
                            </td>
                            <td>{b.requests}</td>
                            <td>{b.bookings} <small>{percent(b.bookings, b.requests)}</small></td>
                            <td className={b.cancelled ? "bad-text" : ""}>{b.cancelled}</td>
                            <td>{euros(b.tripsValueCents, report.currency, lang)}</td>
                            <td>{euros(b.feeCents, report.currency, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              {report.owners.length ? (
                <section className="block">
                  <h3>{t.owners}</h3>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>{t.ownerCols.map((c) => <th key={c}>{c}</th>)}</tr>
                      </thead>
                      <tbody>
                        {report.owners.map((o) => {
                          const verdict = ownerVerdict(o, lang);
                          const needAnswer = o.answered + o.noAnswer;
                          return (
                            <tr key={o.key ?? "none"}>
                              <td>
                                <strong>{o.name || t.noOwner}</strong>
                              </td>
                              <td>{o.requests}</td>
                              <td>{o.bookings}</td>
                              <td>{needAnswer ? `${o.answered} / ${needAnswer}` : "—"}</td>
                              <td>{answerTimeText(o.medianAnswerMinutes, lang)}</td>
                              <td>{o.declined}</td>
                              <td className={`${verdict.tone}-text`}>{verdict.text}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="muted small">{t.ownerHint}</p>
                </section>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <style jsx>{`
        .reports {
          display: grid;
          gap: 14px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.66);
          margin: 0;
        }
        .small {
          font-size: 13px;
        }
        .hint {
          margin-top: -8px;
          text-align: right;
        }
        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .chips button,
        .custom button,
        .download button {
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 8px;
          background: transparent;
          color: rgba(246, 243, 237, 0.9);
          cursor: pointer;
          font: inherit;
          font-weight: 700;
          padding: 7px 12px;
        }
        .chips button.active {
          border-color: rgba(159, 216, 255, 0.4);
          background: rgba(159, 216, 255, 0.14);
          color: #dff3ff;
        }
        .download button.primary {
          border-color: rgba(120, 220, 160, 0.45);
          background: rgba(120, 220, 160, 0.16);
          color: #d9ffe6;
        }
        button:disabled {
          opacity: 0.45;
          cursor: default;
        }
        .custom {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
        }
        .custom input {
          margin-left: 6px;
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.04);
          color: inherit;
          font: inherit;
          padding: 6px 8px;
          color-scheme: dark;
        }
        .period {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 18px;
        }
        .download {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          font-size: 14px;
        }
        .body {
          display: grid;
          gap: 14px;
          transition: opacity 0.15s;
        }
        .body.stale {
          opacity: 0.55;
        }
        .alert {
          margin: 0;
          border-left: 4px solid #ff8a80;
          border-radius: 8px;
          background: rgba(255, 138, 128, 0.1);
          color: #ffd6d1;
          font-weight: 700;
          padding: 10px 14px;
        }
        .block {
          display: grid;
          gap: 10px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 12px;
          background: rgba(14, 18, 24, 0.92);
          padding: 14px;
        }
        h3 {
          margin: 0;
          font-size: 18px;
        }
        h3 small {
          margin-left: 8px;
          color: rgba(246, 243, 237, 0.55);
          font-size: 13px;
          font-weight: 400;
        }
        .tiles {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
          gap: 10px;
        }
        .tile {
          display: grid;
          gap: 4px;
          align-content: start;
          border: 1px solid rgba(255, 255, 255, 0.09);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.025);
          padding: 12px;
        }
        .tile span {
          color: rgba(246, 243, 237, 0.7);
          font-size: 14px;
        }
        .tile strong {
          font-size: 24px;
          font-variant-numeric: tabular-nums;
        }
        .tile small {
          color: rgba(246, 243, 237, 0.55);
          font-size: 12px;
        }
        .tile.main {
          border-color: rgba(120, 220, 160, 0.35);
          background: rgba(120, 220, 160, 0.08);
        }
        .tile.main strong {
          color: #b9f5cf;
          font-size: 28px;
        }
        .funnel {
          margin: 0;
          font-size: 17px;
          font-weight: 700;
        }
        .outcomes {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
          gap: 6px 18px;
        }
        .outcomes li {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
          padding: 6px 0;
        }
        .outcomes li.good strong {
          color: #9fe6b8;
        }
        .outcomes li.bad {
          color: #ffb4ab;
        }
        .scroll {
          overflow-x: auto;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-variant-numeric: tabular-nums;
        }
        th {
          color: rgba(246, 243, 237, 0.58);
          font-size: 12px;
          font-weight: 600;
          text-align: left;
          padding: 6px 10px;
          white-space: nowrap;
        }
        td {
          border-top: 1px solid rgba(255, 255, 255, 0.07);
          padding: 9px 10px;
          vertical-align: top;
        }
        td strong {
          display: block;
        }
        td small {
          color: rgba(246, 243, 237, 0.55);
          font-size: 12px;
        }
        .bad-text {
          color: #ffb4ab;
          font-weight: 700;
        }
        .good-text {
          color: #9fe6b8;
        }
        .neutral-text {
          color: rgba(246, 243, 237, 0.66);
        }
      `}</style>
    </section>
  );
}
