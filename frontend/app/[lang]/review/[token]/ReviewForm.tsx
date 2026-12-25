"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Lang } from "@/i18n";
import { REVIEW_BODY_MAX, reviewCopy, reviewErrorText } from "@/lib/reviews";

type Props = { lang: Lang; token: string; boatHref: string | null };

const primary: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 48,
  padding: "0 22px",
  borderRadius: 10,
  border: "1px solid #1f7a4d",
  background: "#1f7a4d",
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
};

export default function ReviewForm({ lang, token, boatHref }: Props) {
  const c = reviewCopy(lang);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const sending = useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (rating < 1) {
      setError(c.chooseRating);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/reviews/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, body }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) setDone(true);
      else if (data?.code === "already_reviewed") {
        setDone(true);
      } else setError(reviewErrorText(data?.code, lang));
    } catch {
      setError(c.failed);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section style={{ marginTop: 18 }}>
        <p style={{ fontSize: 22, color: "#f5c451", margin: "0 0 8px", letterSpacing: 2 }}>{"★".repeat(rating)}</p>
        <p style={{ fontWeight: 700 }}>{c.thanks}</p>
        {boatHref ? (
          <p>
            <Link href={boatHref}>{c.seeBoat}</Link>
          </p>
        ) : null}
      </section>
    );
  }

  const shown = hover || rating;
  return (
    <form onSubmit={submit} style={{ marginTop: 18, display: "grid", gap: 14 }}>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 700, marginBottom: 8 }}>{c.yourRating}</legend>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }} onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} — ${c.ratingLabels[n]}`}
              aria-pressed={rating === n}
              onClick={() => {
                setRating(n);
                setError("");
              }}
              onMouseEnter={() => setHover(n)}
              onFocus={() => setHover(n)}
              onBlur={() => setHover(0)}
              style={{
                fontSize: 38,
                lineHeight: 1,
                width: 48,
                height: 48,
                background: "transparent",
                border: 0,
                cursor: "pointer",
                color: n <= shown ? "#f5c451" : "rgba(255,255,255,0.3)",
              }}
            >
              ★
            </button>
          ))}
          <span style={{ marginLeft: 8, opacity: 0.85, minWidth: 90 }}>{shown ? c.ratingLabels[shown] : ""}</span>
        </div>
      </fieldset>

      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontWeight: 700 }}>{c.yourText}</span>
        <textarea
          value={body}
          maxLength={REVIEW_BODY_MAX}
          rows={6}
          placeholder={c.placeholder}
          onChange={(e) => setBody(e.target.value)}
          style={{
            width: "100%",
            padding: 12,
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.18)",
            background: "rgba(255,255,255,0.06)",
            color: "inherit",
            font: "inherit",
            resize: "vertical",
          }}
        />
        {body.length > REVIEW_BODY_MAX - 200 ? (
          <span style={{ fontSize: 13, opacity: 0.7 }}>{c.left(REVIEW_BODY_MAX - body.length)}</span>
        ) : null}
      </label>

      <p style={{ margin: 0, fontSize: 14, opacity: 0.75, lineHeight: 1.5 }}>{c.privacy}</p>
      {error ? (
        <p role="alert" style={{ margin: 0, color: "#ff8a7a" }}>
          {error}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={busy} style={{ ...primary, opacity: busy ? 0.7 : 1 }}>
          {busy ? c.sending : c.send}
        </button>
      </div>
    </form>
  );
}
