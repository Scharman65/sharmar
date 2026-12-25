"use client";

// Admin "Boats → Reviews" (stage E): every guest review; hide a violation with a reason or show it again.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lang } from "@/i18n";
import {
  adminReviewCopy,
  adminReviewErrorText,
  dateText,
  filterAdminReviews,
  reviewCopy,
  stars,
  tripMonthText,
  type AdminReview,
  type AdminReviewFilter,
} from "@/lib/reviews";

type Props = { lang: Lang; canAct: boolean };

export default function AdminReviewsSection({ lang, canAct }: Props) {
  const c = adminReviewCopy(lang);
  const pub = reviewCopy(lang);
  const [reviews, setReviews] = useState<AdminReview[] | null>(null);
  const [filter, setFilter] = useState<AdminReviewFilter>("all");
  const [hidingId, setHidingId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/admin/reviews", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.reviews)) setReviews(data.reviews);
      else {
        setReviews([]);
        setError(adminReviewErrorText(data?.code, lang));
      }
    } catch {
      setReviews([]);
      setError(adminReviewErrorText(null, lang));
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => filterAdminReviews(reviews ?? [], filter), [reviews, filter]);
  const hiddenCount = (reviews ?? []).filter((r) => r.hidden).length;

  async function act(id: number, action: "hide" | "show") {
    if (sending.current) return;
    if (action === "hide" && reason.trim().length < 3) {
      setError(adminReviewErrorText("reason_required", lang));
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/reviews/${id}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "hide" ? { reason } : {}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) setError(adminReviewErrorText(data?.code, lang));
      setHidingId(null);
      setReason("");
      await load();
    } catch {
      setError(adminReviewErrorText(null, lang));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="reviews">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{c.title}</h2>
        <button type="button" className="ghost" onClick={() => void load()}>
          {c.refresh}
        </button>
      </div>
      <p className="muted" style={{ lineHeight: 1.5, margin: 0 }}>
        {c.hint}
      </p>

      <div className="chips" role="group">
        {(["all", "visible", "hidden"] as AdminReviewFilter[]).map((f) => (
          <button key={f} type="button" className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>
            {f === "all" ? `${c.all} (${reviews?.length ?? 0})` : f === "visible" ? c.visible : `${c.hiddenTab} (${hiddenCount})`}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" style={{ color: "#ff8a7a" }}>
          {error}
        </p>
      ) : null}
      {reviews !== null && !shown.length ? <p className="muted">{c.empty}</p> : null}

      <div style={{ display: "grid", gap: 12 }}>
        {shown.map((r) => {
          const month = tripMonthText(r.trip_month, lang);
          return (
            <article
              key={r.id}
              style={{
                padding: 14,
                borderRadius: 12,
                border: `1px solid ${r.hidden ? "rgba(255,179,107,0.45)" : "rgba(255,255,255,0.12)"}`,
                background: "rgba(255,255,255,0.03)",
              }}
            >
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                <span style={{ color: "#f5c451", letterSpacing: 1 }} aria-label={`${r.rating}/5`}>
                  {stars(r.rating)}
                </span>
                <strong>{r.boat_title || r.boat_document_id}</strong>
                <span>· {r.guest_name || pub.guest}</span>
                <span className="muted">· {month ? `${pub.trip}: ${month} · ` : ""}{dateText(r.created_at, lang)}</span>
                {r.public_token ? (
                  <span className="muted">
                    · {c.request} SH-{r.public_token.slice(0, 8).toUpperCase()}
                  </span>
                ) : null}
                {r.hidden ? (
                  <span style={{ padding: "1px 8px", borderRadius: 999, background: "rgba(255,179,107,0.2)", color: "#ffb36b" }}>
                    {c.hiddenBadge}
                  </span>
                ) : null}
              </div>
              <p style={{ margin: "8px 0 0", lineHeight: 1.6, whiteSpace: "pre-line" }}>
                {r.body || <span className="muted">{c.noText}</span>}
              </p>
              {r.hidden && r.hidden_reason ? (
                <p className="muted" style={{ margin: "6px 0 0" }}>
                  {c.reasonLabel}: {r.hidden_reason}
                </p>
              ) : null}
              {r.owner_reply ? (
                <div style={{ margin: "8px 0 0 14px", paddingLeft: 10, borderLeft: "3px solid rgba(255,255,255,0.25)" }}>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    {c.ownerReply}
                  </p>
                  <p style={{ margin: "2px 0 0", whiteSpace: "pre-line" }}>{r.owner_reply}</p>
                </div>
              ) : null}

              {canAct ? (
                hidingId === r.id ? (
                  <div style={{ marginTop: 10, display: "grid", gap: 8, maxWidth: 520 }}>
                    <input
                      value={reason}
                      maxLength={300}
                      placeholder={c.reason}
                      onChange={(e) => setReason(e.target.value)}
                      aria-label={c.reason}
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" className="danger" disabled={busy} onClick={() => void act(r.id, "hide")}>
                        {c.confirmHide}
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy}
                        onClick={() => {
                          setHidingId(null);
                          setReason("");
                          setError("");
                        }}
                      >
                        {c.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: 10 }}>
                    {r.hidden ? (
                      <button type="button" className="ghost" disabled={busy} onClick={() => void act(r.id, "show")}>
                        {c.show}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy}
                        onClick={() => {
                          setHidingId(r.id);
                          setReason("");
                          setError("");
                        }}
                      >
                        {c.hide}
                      </button>
                    )}
                  </div>
                )
              ) : null}
            </article>
          );
        })}
      </div>
      <style jsx>{`
        .reviews {
          display: grid;
          gap: 12px;
        }
        .muted {
          color: rgba(246, 243, 237, 0.66);
        }
        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        button {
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
        button.danger {
          border-color: rgba(255, 138, 122, 0.5);
          background: rgba(255, 138, 122, 0.16);
          color: #ffd9d3;
        }
        button:disabled {
          opacity: 0.45;
          cursor: default;
        }
        input {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.04);
          color: inherit;
          font: inherit;
          padding: 8px 10px;
        }
      `}</style>
    </section>
  );
}
