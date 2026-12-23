"use client";

import { useEffect, useState } from "react";
import type { Lang } from "@/i18n";
import AdminAutoTranslation from "./AdminAutoTranslation";
import type { TranslationJob } from "@/lib/adminAutoTranslation";
import {
  REQUIRED_ADMIN_LOCALES,
  asText,
  localeLabel,
  resolveLogicalBoatSourceLocale,
  strapiLocaleFromLang,
  type LogicalBoat,
} from "@/lib/adminUnifiedBoatWorkflow";

type Props = {
  lang: Lang;
  logicalBoats: LogicalBoat[];
  onRefresh: () => void | Promise<void>;
};

const T = {
  ru: { routes: "Маршруты", editor: "Полный редактор переводов", empty: "Лодок пока нет.", intro: "По одной строке на лодку: какие языки есть и как прошёл автоматический перевод." },
  en: { routes: "Routes", editor: "Full translation editor", empty: "No boats yet.", intro: "One line per boat: which languages exist and how the automatic translation went." },
  me: { routes: "Rute", editor: "Puni uređivač prevoda", empty: "Još nema plovila.", intro: "Jedan red po plovilu: koji jezici postoje i kako je prošao automatski prevod." },
} satisfies Record<Lang, Record<string, string>>;

// Translations tab: one card per boat (it listed every language row twice and ticked boats that only had a title).
export default function AdminTranslationsSection({ lang, logicalBoats, onRefresh }: Props) {
  const t = T[lang];
  const [jobs, setJobs] = useState<Record<string, TranslationJob>>({});
  const [configured, setConfigured] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/translations/auto", { credentials: "same-origin", cache: "no-store" });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; configured?: boolean; jobs?: TranslationJob[] } | null;
        if (cancelled || !res.ok || !json?.ok) return;
        setConfigured(json.configured === true);
        setJobs(Object.fromEntries((json.jobs ?? []).map((job) => [job.boatDocumentId, job])));
      } catch {
        // Status is informational.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  if (!logicalBoats.length) return <p className="admin-muted">{t.empty}</p>;

  return (
    <section className="admin-list">
      <p className="admin-muted">{t.intro}</p>
      {logicalBoats.map((boat) => {
        const primary = boat.locales[strapiLocaleFromLang(lang)] ?? boat.primary;
        const routeTitle = (routeDocumentId: string) => {
          const route = boat.routes.find((item) => item.documentId === routeDocumentId);
          return route ? asText((route.locales[strapiLocaleFromLang(lang)] ?? route.primary).title) || null : null;
        };
        return (
          <article className="admin-card" key={`tr-${boat.documentId}`}>
            <div className="admin-row">
              <div>
                <h2>{asText(primary.title) || boat.documentId}</h2>
                <p className="admin-muted">
                  {REQUIRED_ADMIN_LOCALES.map((locale) => `${localeLabel(locale)} ${boat.locales[locale] ? "✓" : "—"}`).join(" · ")}
                  {" · "}
                  {t.routes}: {boat.routes.length}
                </p>
              </div>
              <a href={`/${lang}/admin/translations/preview?boatDocumentId=${encodeURIComponent(boat.documentId)}`}>{t.editor}</a>
            </div>
            <AdminAutoTranslation
              lang={lang}
              documentId={boat.documentId}
              job={jobs[boat.documentId] ?? null}
              configured={configured}
              defaultSource={resolveLogicalBoatSourceLocale(boat, strapiLocaleFromLang(lang))}
              routeTitle={routeTitle}
              onDone={async () => {
                setReload((value) => value + 1);
                await onRefresh();
              }}
            />
          </article>
        );
      })}
    </section>
  );
}
