"use client";

// Admin "Log": admin decisions as plain sentences, grouped by day (admin restructure 24.12.2026).
import { useMemo, useState } from "react";

import { journalLines, type JournalKind } from "@/lib/adminJournal";
import type { AdminLang } from "@/lib/adminOwners";

type JsonRecord = Record<string, unknown>;
type Props = {
  lang: AdminLang;
  events: JsonRecord[];
  names: { owners: Record<string, string>; boats: Record<string, string>; routes: Record<string, string> };
};

const T = {
  ru: { lead: "Решения администраторов: кто, что и когда сделал. Последние 50 записей.", empty: "Записей пока нет.", filters: { all: "Все", owner: "Владельцы", boat: "Лодки", route: "Маршруты" } },
  en: { lead: "Admin decisions: who did what and when. The last 50 records.", empty: "No records yet.", filters: { all: "All", owner: "Owners", boat: "Boats", route: "Routes" } },
  me: { lead: "Odluke administratora: ko je šta i kada uradio. Posljednjih 50 zapisa.", empty: "Još nema zapisa.", filters: { all: "Svi", owner: "Vlasnici", boat: "Plovila", route: "Rute" } },
};

type Filter = "all" | Exclude<JournalKind, "other">;
const FILTERS: Filter[] = ["all", "owner", "boat", "route"];

export default function AdminJournalSection({ lang, events, names }: Props) {
  const t = T[lang];
  const [filter, setFilter] = useState<Filter>("all");
  const lines = useMemo(() => journalLines(events, names, lang), [events, names, lang]);
  const visible = filter === "all" ? lines : lines.filter((line) => line.kind === filter);
  const days = useMemo(() => {
    const groups: Array<{ day: string; items: typeof visible }> = [];
    for (const line of visible) {
      const last = groups[groups.length - 1];
      if (last && last.day === line.day) last.items.push(line);
      else groups.push({ day: line.day, items: [line] });
    }
    return groups;
  }, [visible]);

  return (
    <section className="journal">
      <p className="muted">{t.lead}</p>
      <div className="filters">
        {FILTERS.map((f) => (
          <button key={f} type="button" className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
            {t.filters[f]}
          </button>
        ))}
      </div>
      {!visible.length ? <p className="muted">{t.empty}</p> : null}
      {days.map((group) => (
        <div key={group.day} className="day">
          <h3>{group.day}</h3>
          <ul>
            {group.items.map((line) => (
              <li key={line.key}>
                <span className="time">{line.time}</span>
                <span>
                  {line.sentence}
                  {line.comment ? <span className="comment">«{line.comment}»</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <style jsx>{`
        .journal {
          display: grid;
          gap: 12px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.66);
          margin: 0;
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
        h3 {
          margin: 6px 0;
          font-size: 15px;
          color: rgba(246, 243, 237, 0.7);
        }
        ul {
          list-style: none;
          margin: 0;
          padding: 0;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 10px;
          background: rgba(14, 18, 24, 0.92);
        }
        li {
          display: grid;
          grid-template-columns: 56px 1fr;
          gap: 10px;
          padding: 10px 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.06);
        }
        li:first-child {
          border-top: none;
        }
        .time {
          color: rgba(246, 243, 237, 0.6);
          font-variant-numeric: tabular-nums;
        }
        .comment {
          display: block;
          color: rgba(246, 243, 237, 0.66);
          font-size: 14px;
          margin-top: 2px;
        }
      `}</style>
    </section>
  );
}
