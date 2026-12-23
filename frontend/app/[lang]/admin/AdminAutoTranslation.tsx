"use client";

import { useState } from "react";
import {
  autoTranslationTexts,
  runErrorText,
  statusLine,
  warningLines,
  type AutoLang,
  type TranslationJob,
} from "@/lib/adminAutoTranslation";

type Props = {
  lang: AutoLang;
  documentId: string;
  job: TranslationJob | null;
  configured: boolean;
  defaultSource: string | null;
  routeTitle: (documentId: string) => string | null;
  onDone: () => void | Promise<void>;
};

const SOURCES = [
  { value: "ru", label: "RU" },
  { value: "en", label: "EN" },
  { value: "sr-Latn-ME", label: "ME" },
];

function when(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    timeZone: "Europe/Podgorica",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Automatic translation status of one boat, with "translate again" from a chosen language (stage A).
export default function AdminAutoTranslation({ lang, documentId, job, configured, defaultSource, routeTitle, onDone }: Props) {
  const t = autoTranslationTexts(lang);
  const [source, setSource] = useState<string>(job?.sourceLocale || defaultSource || "ru");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const warnings = job ? warningLines(job, lang, routeTitle) : [];
  const problem = job?.status === "failed" || job?.status === "needs_review" || job?.status === "needs_source";

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/translations/auto/${encodeURIComponent(documentId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ sourceLocale: source }),
      });
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || json?.ok !== true) {
        setMessage({ ok: false, text: runErrorText(typeof json?.code === "string" ? json.code : `http_${res.status}`, lang) });
      } else {
        setMessage({ ok: true, text: json.status === "needs_review" ? t.runNeedsReview : t.runDone });
      }
      await onDone();
    } catch {
      setMessage({ ok: false, text: runErrorText("network_error", lang) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auto-translation">
      <h4>{t.title}</h4>
      <p className={problem ? "admin-warning" : "admin-muted"}>{statusLine(job, configured, lang, when)}</p>
      {warnings.length ? (
        <ul className="admin-warning">
          {warnings.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {configured ? (
        <div className="auto-translation-run">
          <label>
            {t.from}{" "}
            <select value={source} onChange={(event) => setSource(event.target.value)} disabled={busy}>
              {SOURCES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => void run()} disabled={busy || Boolean(job?.running)}>
            {busy ? autoTranslationTexts(lang).running : t.run}
          </button>
        </div>
      ) : null}
      {message ? (
        <p className={message.ok ? "admin-success" : "admin-warning"} role="status">
          {message.text}
        </p>
      ) : null}
      <style jsx>{`
        .auto-translation-run {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
        }
        .auto-translation ul {
          margin: 6px 0;
          padding-left: 18px;
        }
      `}</style>
    </section>
  );
}
