// Guest reviews (stage E): the page behind the link in the e-mail sent a few hours after the trip.
import type { Metadata } from "next";
import Link from "next/link";
import { isLang, type Lang } from "@/i18n";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { tripWhenText } from "@/lib/tripConfirmation";
import { REVIEW_TOKEN, inviteStateText, reviewCopy, stars, type InviteView } from "@/lib/reviews";
import ReviewForm from "./ReviewForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ lang: string; token: string }> };

async function loadInvite(token: string, lang: Lang): Promise<{ view: InviteView | null; failed: boolean }> {
  if (!REVIEW_TOKEN.test(token)) return { view: null, failed: false };
  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
  const auth = ownerInternalHeader();
  if (!base || !auth) return { view: null, failed: true };
  try {
    const res = await fetch(`${base}/api/reviews/invite/${encodeURIComponent(token)}?lang=${lang}`, { headers: auth, cache: "no-store" });
    if (res.status === 404) return { view: null, failed: false };
    const data = await res.json().catch(() => null);
    return data?.ok && typeof data.state === "string" ? { view: data, failed: false } : { view: null, failed: true };
  } catch {
    return { view: null, failed: true };
  }
}

export default async function ReviewPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const c = reviewCopy(lang);
  const { view, failed } = await loadInvite(token, lang);

  const box: React.CSSProperties = { maxWidth: 560, margin: "40px auto", padding: "0 16px" };
  if (!view) {
    return (
      <main style={box}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>{c.pageTitle}</h1>
        <p>{failed ? c.failed : c.invalid}</p>
      </main>
    );
  }

  const boatHref = view.boat_slug ? `/${lang}/boats/${encodeURIComponent(view.boat_slug)}` : null;
  const when = view.trip_start_utc && view.trip_end_utc ? tripWhenText(view.trip_start_utc, view.trip_end_utc, lang) : null;
  const stateText = inviteStateText(view.state, lang);

  return (
    <main style={box}>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>{c.pageTitle}</h1>
      <section style={{ padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.04)" }}>
        {view.boat_title ? (
          <div style={{ display: "flex", gap: 8, padding: "6px 0" }}>
            <span style={{ opacity: 0.7, minWidth: 90 }}>{c.boat}</span>
            <strong>{view.boat_title}</strong>
          </div>
        ) : null}
        {when ? (
          <div style={{ display: "flex", gap: 8, padding: "6px 0" }}>
            <span style={{ opacity: 0.7, minWidth: 90 }}>{c.when}</span>
            <strong>{when}</strong>
          </div>
        ) : null}
      </section>

      {view.state === "open" ? (
        <ReviewForm lang={lang} token={token} boatHref={boatHref} />
      ) : (
        <section style={{ marginTop: 18 }}>
          {view.review ? (
            <p style={{ fontSize: 22, color: "#f5c451", margin: "0 0 8px", letterSpacing: 2 }} aria-label={`${view.review.rating}/5`}>
              {stars(view.review.rating)}
            </p>
          ) : null}
          {stateText ? <p style={{ lineHeight: 1.6 }}>{stateText}</p> : null}
          {boatHref ? (
            <p>
              <Link href={boatHref}>{c.seeBoat}</Link>
            </p>
          ) : null}
        </section>
      )}
    </main>
  );
}
