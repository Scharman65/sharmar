"use client";

// Admin "Today": everything that needs the admin now, the most urgent first (admin restructure 24.12.2026).
import { useEffect, useMemo, useState } from "react";

import type { AdminBookingRow } from "@/lib/adminBookings";
import type { TranslationJob } from "@/lib/adminAutoTranslation";
import type { AdminLang } from "@/lib/adminOwners";
import { buildTodayItems, type TodayBoat, type TodayItem } from "@/lib/adminToday";

type JsonRecord = Record<string, unknown>;

type Props = {
  lang: AdminLang;
  owners: JsonRecord[];
  boats: TodayBoat[];
  payments: JsonRecord[];
  boatTitles: Record<string, string>;
  onOpen: (target: TodayItem["target"]) => void;
};

const T = {
  ru: {
    title: "Сегодня",
    lead: "Всё, что ждёт вашего решения. Сверху самое срочное.",
    done: "Всё сделано. Новых дел нет.",
    loading: "Собираю список дел…",
    partial: "Часть данных не загрузилась, список может быть неполным.",
    open: "Открыть",
    groups: { bookings: "Заявки и брони", owners: "Владельцы", boats: "Лодки и маршруты", errors: "Ошибки: письма, переводы, оплаты" },
    urgent: "Срочно",
    waiting: "Ждёт решения",
  },
  en: {
    title: "Today",
    lead: "Everything waiting for your decision. The most urgent first.",
    done: "All done. Nothing new to do.",
    loading: "Collecting the to-do list…",
    partial: "Some data did not load; the list may be incomplete.",
    open: "Open",
    groups: { bookings: "Requests and bookings", owners: "Owners", boats: "Boats and routes", errors: "Errors: e-mails, translations, payments" },
    urgent: "Urgent",
    waiting: "Needs a decision",
  },
  me: {
    title: "Danas",
    lead: "Sve što čeka vašu odluku. Najhitnije je na vrhu.",
    done: "Sve je urađeno. Nema novih zadataka.",
    loading: "Pravim listu zadataka…",
    partial: "Dio podataka se nije učitao; lista možda nije potpuna.",
    open: "Otvori",
    groups: { bookings: "Zahtjevi i rezervacije", owners: "Vlasnici", boats: "Plovila i rute", errors: "Greške: mejlovi, prevodi, plaćanja" },
    urgent: "Hitno",
    waiting: "Čeka odluku",
  },
};

const GROUP_ORDER: TodayItem["group"][] = ["bookings", "errors", "owners", "boats"];

export default function AdminTodaySection({ lang, owners, boats, payments, boatTitles, onOpen }: Props) {
  const t = T[lang];
  const [bookings, setBookings] = useState<AdminBookingRow[] | null>(null);
  const [jobs, setJobs] = useState<TranslationJob[] | null>(null);
  const [partial, setPartial] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [b, j] = await Promise.allSettled([
        fetch("/api/admin/bookings?filter=attention&limit=100", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/admin/translations/auto", { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (cancelled) return;
      const bookingsOk = b.status === "fulfilled" && b.value?.ok;
      const jobsOk = j.status === "fulfilled" && j.value?.ok;
      setBookings(bookingsOk ? ((b.value.items ?? []) as AdminBookingRow[]) : []);
      setJobs(jobsOk ? ((j.value.jobs ?? []) as TranslationJob[]) : []);
      setPartial(!bookingsOk || !jobsOk);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const items = useMemo(
    () =>
      bookings && jobs
        ? buildTodayItems({
            lang,
            bookings,
            owners,
            boats,
            payments,
            translationJobs: jobs.map((job) => ({ boatDocumentId: job.boatDocumentId, boatTitle: boatTitles[job.boatDocumentId] ?? "", status: job.status, lastError: job.lastError })),
          })
        : null,
    [bookings, jobs, lang, owners, boats, payments, boatTitles]
  );

  return (
    <section className="today">
      <header>
        <h2>{t.title}</h2>
        <p className="muted">{t.lead}</p>
        {partial ? <p className="warn">{t.partial}</p> : null}
      </header>
      {!items ? <p className="muted">{t.loading}</p> : null}
      {items && !items.length ? <p className="done">✓ {t.done}</p> : null}
      {items
        ? GROUP_ORDER.map((group) => {
            const list = items.filter((item) => item.group === group);
            if (!list.length) return null;
            return (
              <div className="group" key={group}>
                <h3>
                  {t.groups[group]} <span className="count">{list.length}</span>
                </h3>
                <ul>
                  {list.map((item) => (
                    <li key={item.key} className={item.tone}>
                      <span className="badge">{item.tone === "red" ? t.urgent : t.waiting}</span>
                      <span className="text">
                        <strong>{item.title}</strong>
                        {item.detail ? <span className="muted">{item.detail}</span> : null}
                      </span>
                      <button type="button" onClick={() => onOpen(item.target)}>
                        {t.open}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        : null}
      <style jsx>{`
        .today {
          display: grid;
          gap: 16px;
        }
        h2 {
          margin: 0 0 4px;
        }
        h3 {
          margin: 0 0 8px;
          font-size: 17px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.68);
          margin: 0;
        }
        .warn {
          color: #ffd27a;
          margin: 6px 0 0;
        }
        .done {
          border: 1px solid rgba(120, 220, 150, 0.35);
          background: rgba(120, 220, 150, 0.1);
          border-radius: 10px;
          padding: 16px;
          font-weight: 700;
        }
        .count {
          display: inline-block;
          min-width: 22px;
          border-radius: 11px;
          background: rgba(255, 255, 255, 0.12);
          padding: 0 7px;
          font-size: 13px;
          text-align: center;
        }
        ul {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 8px;
        }
        li {
          display: grid;
          grid-template-columns: auto 1fr auto;
          gap: 12px;
          align-items: center;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-left-width: 4px;
          border-radius: 10px;
          background: rgba(14, 18, 24, 0.92);
          padding: 12px 14px;
        }
        li.red {
          border-left-color: #ff6b6b;
        }
        li.yellow {
          border-left-color: #ffd27a;
        }
        .badge {
          font-size: 12px;
          font-weight: 800;
          border-radius: 6px;
          padding: 3px 8px;
          white-space: nowrap;
        }
        li.red .badge {
          background: rgba(255, 107, 107, 0.18);
          color: #ffb3b3;
        }
        li.yellow .badge {
          background: rgba(255, 210, 122, 0.16);
          color: #ffe2a6;
        }
        .text {
          display: grid;
          gap: 2px;
        }
        button {
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 8px;
          background: white;
          color: #111;
          cursor: pointer;
          font-weight: 800;
          padding: 8px 14px;
        }
        @media (max-width: 640px) {
          li {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  );
}
