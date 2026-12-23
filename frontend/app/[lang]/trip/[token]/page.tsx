// Pre-trip confirmation (D6): the page behind the links in the reminder e-mails, for owner and guest.
import type { Metadata } from "next";
import { isLang, type Lang } from "@/i18n";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { formatBookingRange } from "@/lib/bookingTime";
import { isTripView, TRIP_TOKEN_PATTERN, tripTexts, type TripView } from "@/lib/tripConfirmation";
import TripActions from "./TripActions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ lang: string; token: string }> };

async function loadTrip(token: string): Promise<{ view: TripView | null; failed: boolean }> {
  if (!TRIP_TOKEN_PATTERN.test(token)) return { view: null, failed: false };
  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
  const auth = ownerInternalHeader();
  if (!base || !auth) return { view: null, failed: true };
  try {
    const res = await fetch(`${base}/api/trip-confirmations/${encodeURIComponent(token)}`, { headers: auth, cache: "no-store" });
    if (res.status === 404) return { view: null, failed: false };
    const data = await res.json().catch(() => null);
    return isTripView(data?.data) ? { view: data.data, failed: false } : { view: null, failed: true };
  } catch {
    return { view: null, failed: true };
  }
}

export default async function TripPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const t = tripTexts(lang);
  const { view, failed } = await loadTrip(token);

  const box: React.CSSProperties = { maxWidth: 560, margin: "40px auto", padding: "0 16px" };
  if (!view) {
    return (
      <main style={box}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>Sharmar</h1>
        <p>{failed ? t.unavailable : t.notFound}</p>
      </main>
    );
  }

  const row = (label: string, value: string | null) =>
    value ? (
      <div style={{ display: "flex", gap: 8, padding: "6px 0" }}>
        <span style={{ opacity: 0.7, minWidth: 130 }}>{label}</span>
        <strong>{value}</strong>
      </div>
    ) : null;

  return (
    <main style={box}>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>{view.role === "owner" ? t.titleOwner : t.titleGuest}</h1>
      <section style={{ padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.04)" }}>
        {row(t.boat, view.boat_title)}
        {row(t.when, formatBookingRange(view.trip_start_utc, view.trip_end_utc, lang))}
        {row(t.where, view.location_name)}
        {row(t.ref, view.reference)}
      </section>
      <TripActions lang={lang} token={token} initial={view} />
    </main>
  );
}
