"use client";

// Calendar sync block (26.12.2026): the owner's other calendars (iCal links) and the Sharmar link for other
// platforms. The same block is used in the owner dashboard (boatId) and in the admin boat card (documentId).
import { useCallback, useEffect, useState } from "react";
import {
  calendarExportUrl,
  calendarSyncCopy,
  calendarSyncErrorText,
  calendarSyncWarningText,
} from "@/lib/calendarSyncTexts";

type Feed = {
  id: number;
  host: string;
  label: string;
  last_status: "new" | "ok" | "error";
  last_error_code: string | null;
  last_synced_at: string | null;
  events_count: number;
  warning_codes: string[];
  open_conflicts: number;
};

type Props =
  | { lang: string; mode: "owner"; boatId: number; canEdit?: boolean; onChanged?: () => void }
  | { lang: string; mode: "admin"; documentId: string; canEdit?: boolean; onChanged?: () => void };

function endpoint(props: Props): string {
  return props.mode === "owner" ? "/api/owner/calendar-feeds" : `/api/admin/boats/${encodeURIComponent(props.documentId)}/calendar-sync`;
}

function when(iso: string | null, lang: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const locale = lang === "ru" ? "ru-RU" : lang === "me" ? "sr-Latn-ME" : "en-GB";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Podgorica" }).format(d);
}

const box = { border: "1px solid rgba(255,255,255,0.14)", borderRadius: 12, padding: 12, display: "grid", gap: 8 } as const;
const muted = { fontSize: 13, opacity: 0.75, margin: 0 } as const;
const input = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "inherit" } as const;

export default function CalendarSyncPanel(props: Props) {
  const t = calendarSyncCopy(props.lang);
  const canEdit = props.canEdit !== false;
  const base = endpoint(props);
  const listUrl = props.mode === "owner" ? `${base}?boat_id=${props.boatId}` : base;

  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(listUrl, { cache: "no-store", credentials: "same-origin" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(calendarSyncErrorText(json?.error ?? json?.code, props.lang));
        return;
      }
      setFeeds(Array.isArray(json.feeds) ? json.feeds : []);
      setToken(typeof json.export_token === "string" ? json.export_token : null);
      setError(null);
    } catch {
      setError(calendarSyncErrorText(null, props.lang));
    }
  }, [listUrl, props.lang]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(method: "POST" | "DELETE", body?: Record<string, unknown>, query = "") {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const owner = props.mode === "owner" ? { boat_id: props.boatId } : {};
      const res = await fetch(`${base}${query}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        credentials: "same-origin",
        body: body ? JSON.stringify({ ...owner, ...body }) : undefined,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(calendarSyncErrorText(json?.error ?? json?.code, props.lang));
        return null;
      }
      return json;
    } catch {
      setError(calendarSyncErrorText(null, props.lang));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function addFeed() {
    if (!url.trim()) return;
    const json = await send("POST", { url: url.trim(), label: label.trim() });
    if (!json) return;
    setUrl("");
    setLabel("");
    setMessage(json.feed?.last_status === "error" ? calendarSyncErrorText(json.feed.last_error_code, props.lang) : t.added);
    await load();
    props.onChanged?.();
  }

  async function removeFeed(id: number) {
    const query = props.mode === "owner" ? `?boat_id=${props.boatId}&id=${id}` : `?id=${id}`;
    const json = await send("DELETE", undefined, query);
    setConfirmId(null);
    if (!json) return;
    setMessage(t.removed);
    await load();
    props.onChanged?.();
  }

  async function rotate() {
    if (!window.confirm(t.rotateConfirm)) return;
    const json = await send("POST", { action: "rotate_export" });
    if (!json) return;
    setToken(typeof json.export_token === "string" ? json.export_token : token);
    setMessage(t.rotated);
  }

  const exportUrl = token ? calendarExportUrl(token, process.env.NEXT_PUBLIC_STRAPI_URL) : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(exportUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section style={{ display: "grid", gap: 10 }} aria-label={t.title}>
      <div style={{ fontSize: 15, fontWeight: 800 }}>{t.title}</div>
      <p style={muted}>{t.intro}</p>
      {!canEdit ? <p style={muted}>{t.readOnly}</p> : null}
      {error ? <p role="alert" style={{ margin: 0, color: "#fca5a5" }}>{error}</p> : null}
      {message ? <p role="status" style={{ margin: 0, color: "#86efac" }}>{message}</p> : null}

      {feeds === null && !error ? <p style={muted}>{t.loading}</p> : null}

      {token ? (
        <div style={box}>
          <div style={{ fontWeight: 700 }}>{t.exportTitle}</div>
          <p style={muted}>{t.exportHint}</p>
          <input style={input} readOnly value={exportUrl} onFocus={(e) => e.currentTarget.select()} aria-label={t.exportTitle} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="button secondary" onClick={() => void copyLink()}>
              {copied ? t.copied : t.copy}
            </button>
            {canEdit ? (
              <button type="button" className="button secondary" disabled={busy} onClick={() => void rotate()}>
                {t.rotate}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {feeds !== null ? (
        <div style={box}>
          <div style={{ fontWeight: 700 }}>{t.importTitle}</div>
          <p style={muted}>{t.importHint}</p>
          {feeds.length === 0 ? <p style={muted}>{t.none}</p> : null}
          {feeds.map((feed) => {
            const status =
              feed.last_status === "ok"
                ? `${t.ok} · ${t.updated} ${when(feed.last_synced_at, props.lang)} · ${t.events}: ${feed.events_count}`
                : feed.last_status === "error"
                  ? `${t.error}: ${calendarSyncErrorText(feed.last_error_code, props.lang)}${feed.last_synced_at ? ` (${t.updated} ${when(feed.last_synced_at, props.lang)})` : ""}`
                  : t.waiting;
            return (
              <div key={feed.id} style={{ ...box, borderColor: feed.last_status === "error" ? "rgba(248,113,113,0.5)" : "rgba(255,255,255,0.14)" }}>
                <div style={{ fontWeight: 700 }}>{feed.label || feed.host}</div>
                {feed.label ? <p style={muted}>{feed.host}</p> : null}
                <p style={{ ...muted, opacity: 0.9, color: feed.last_status === "error" ? "#fca5a5" : undefined }}>{status}</p>
                {feed.warning_codes.map((code) => {
                  const text = calendarSyncWarningText(code, props.lang);
                  return text ? <p key={code} style={{ ...muted, color: "#fcd34d" }}>{text}</p> : null;
                })}
                {feed.open_conflicts > 0 ? (
                  <p style={{ margin: 0, color: "#fca5a5", fontWeight: 700 }}>
                    {t.conflicts}: {feed.open_conflicts}. {t.conflictsHint}
                  </p>
                ) : null}
                {canEdit ? (
                  confirmId === feed.id ? (
                    <div style={{ display: "grid", gap: 6 }}>
                      <p style={muted}>{t.removeConfirm}</p>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button type="button" className="button secondary" disabled={busy} onClick={() => void removeFeed(feed.id)}>
                          {t.yes}
                        </button>
                        <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmId(null)}>
                          {t.no}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmId(feed.id)}>
                        {t.remove}
                      </button>
                    </div>
                  )
                ) : null}
              </div>
            );
          })}

          {canEdit && feeds.length < 5 ? (
            <div style={{ display: "grid", gap: 6 }}>
              <label style={{ display: "grid", gap: 4 }}>
                <span style={muted}>{t.url}</span>
                <input style={input} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… .ics" inputMode="url" autoComplete="off" />
              </label>
              <label style={{ display: "grid", gap: 4 }}>
                <span style={muted}>{t.label}</span>
                <input style={input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t.labelPlaceholder} maxLength={80} />
              </label>
              <div>
                <button type="button" className="button secondary" disabled={busy || !url.trim()} onClick={() => void addFeed()}>
                  {busy ? t.adding : t.add}
                </button>
              </div>
            </div>
          ) : null}
          <p style={muted}>{t.updatesEvery}</p>
        </div>
      ) : null}
    </section>
  );
}

/** The block folded; it loads only when opened (the admin list has many boats). */
export function CalendarSyncDetails(props: Props & { className?: string }) {
  const [open, setOpen] = useState(false);
  const { className, ...panel } = props;
  return (
    <details className={className} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{calendarSyncCopy(props.lang).title}</summary>
      {open ? <CalendarSyncPanel {...(panel as Props)} /> : null}
    </details>
  );
}
