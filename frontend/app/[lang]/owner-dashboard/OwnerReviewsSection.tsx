"use client";

// Guest reviews (stage E) in the owner's cabinet: every review of his boats, one answer each.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Lang } from "@/i18n";
import {
  REPLY_MAX,
  dateText,
  ownerReplyErrorText,
  ownerReviewCopy,
  reviewCopy,
  stars,
  tripMonthText,
  type OwnerReview,
} from "@/lib/reviews";

type Props = { lang: string };

export default function OwnerReviewsSection({ lang: rawLang }: Props) {
  const lang: Lang = rawLang === "ru" || rawLang === "me" ? rawLang : "en";
  const c = ownerReviewCopy(lang);
  const pub = reviewCopy(lang);
  const [reviews, setReviews] = useState<OwnerReview[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/owner/reviews", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      setReviews(res.ok && Array.isArray(data?.reviews) ? data.reviews : []);
    } catch {
      setReviews([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function sendReply(id: number) {
    if (sending.current) return;
    if (text.trim().length < 2) {
      setError(ownerReplyErrorText("reply_required", lang));
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/owner/reviews/${id}/reply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.review) {
        setReviews((prev) => (prev ?? []).map((r) => (r.id === id ? { ...r, ...data.review } : r)));
        setOpenId(null);
        setText("");
      } else {
        setError(ownerReplyErrorText(data?.code, lang));
        if (data?.code === "already_replied") void load();
      }
    } catch {
      setError(ownerReplyErrorText(null, lang));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (reviews === null) return null;

  return (
    <section id="owner-reviews" style={{ marginTop: 28 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 24 }}>{c.title}</h2>
      <p className="kicker" style={{ margin: "0 0 14px", lineHeight: 1.5 }}>
        {c.hint}
      </p>
      {reviews.length === 0 ? (
        <div className="card" style={{ padding: 18 }}>
          <p style={{ margin: 0 }}>{c.empty}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {reviews.map((r) => {
            const month = tripMonthText(r.trip_month, lang);
            return (
              <div key={r.id} className="card" style={{ padding: 16, opacity: r.hidden ? 0.75 : 1 }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                  <span style={{ color: "#f5c451", letterSpacing: 1 }} aria-label={`${r.rating}/5`}>
                    {stars(r.rating)}
                  </span>
                  <strong>{r.guest_name || pub.guest}</strong>
                  {r.boat_title ? <span style={{ opacity: 0.8 }}>· {r.boat_title}</span> : null}
                  <span style={{ opacity: 0.6, fontSize: 14 }}>{month ? `${pub.trip}: ${month}` : dateText(r.created_at, lang)}</span>
                </div>
                {r.hidden ? (
                  <p style={{ margin: "6px 0 0", fontSize: 14, color: "#ffb36b" }}>{c.hidden}</p>
                ) : null}
                {r.body ? <p style={{ margin: "8px 0 0", lineHeight: 1.6, whiteSpace: "pre-line" }}>{r.body}</p> : null}

                {r.owner_reply ? (
                  <div style={{ margin: "10px 0 0 14px", padding: "8px 12px", borderLeft: "3px solid rgba(255,255,255,0.25)" }}>
                    <p style={{ margin: 0, fontSize: 13, opacity: 0.7 }}>{c.yourReply}</p>
                    <p style={{ margin: "4px 0 0", lineHeight: 1.6, whiteSpace: "pre-line" }}>{r.owner_reply}</p>
                  </div>
                ) : openId === r.id ? (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    <textarea
                      value={text}
                      maxLength={REPLY_MAX}
                      rows={4}
                      placeholder={c.replyPlaceholder}
                      onChange={(e) => setText(e.target.value)}
                      style={{
                        width: "100%",
                        padding: 10,
                        borderRadius: 10,
                        border: "1px solid rgba(255,255,255,0.18)",
                        background: "rgba(255,255,255,0.06)",
                        color: "inherit",
                        font: "inherit",
                      }}
                    />
                    {error ? (
                      <p role="alert" style={{ margin: 0, color: "#ff8a7a" }}>
                        {error}
                      </p>
                    ) : null}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" className="button" disabled={busy} onClick={() => void sendReply(r.id)}>
                        {busy ? c.sending : c.send}
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={busy}
                        onClick={() => {
                          setOpenId(null);
                          setText("");
                          setError("");
                        }}
                      >
                        {c.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setOpenId(r.id);
                        setText("");
                        setError("");
                      }}
                    >
                      {c.reply}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
