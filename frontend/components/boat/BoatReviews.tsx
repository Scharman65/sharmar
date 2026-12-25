// Guest reviews (stage E) on the boat page: average, count, the latest reviews and the owner's answers.
import type { Lang } from "@/i18n";
import { fetchBoatReviews } from "@/lib/strapi";
import { reviewCopy, reviewsCountText, stars, tripMonthText } from "@/lib/reviews";

type Props = { lang: Lang; documentId: string | null | undefined };

export async function BoatReviews({ lang, documentId }: Props) {
  if (!documentId) return null;
  const data = await fetchBoatReviews(documentId);
  if (!data) return null;
  const c = reviewCopy(lang);

  return (
    <section
      aria-labelledby="boat-reviews-title"
      style={{
        marginTop: 18,
        border: "1px solid rgba(255, 255, 255, 0.12)",
        borderRadius: 18,
        padding: 18,
        background: "rgba(255, 255, 255, 0.045)",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h2 id="boat-reviews-title" style={{ margin: 0, fontSize: 22 }}>
          {c.sectionTitle}
        </h2>
        {data.count > 0 && data.average !== null ? (
          <span style={{ fontSize: 18 }}>
            <span style={{ color: "#f5c451" }} aria-hidden="true">
              ★
            </span>{" "}
            <strong>{data.average.toFixed(1)}</strong>
            <span style={{ opacity: 0.75 }}> · {reviewsCountText(data.count, lang)}</span>
          </span>
        ) : null}
      </div>

      {data.reviews.length === 0 ? (
        <p style={{ margin: "10px 0 0", opacity: 0.8 }}>{c.noReviews}</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "14px 0 0", display: "grid", gap: 14 }}>
          {data.reviews.map((r) => {
            const month = tripMonthText(r.trip_month, lang);
            return (
              <li key={r.id} style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 12 }}>
                <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                  <span style={{ color: "#f5c451", letterSpacing: 1 }} aria-label={`${r.rating}/5`}>
                    {stars(r.rating)}
                  </span>
                  <strong>{r.guest_name || c.guest}</strong>
                  {month ? (
                    <span style={{ opacity: 0.65, fontSize: 14 }}>
                      {c.trip}: {month}
                    </span>
                  ) : null}
                </div>
                {r.body ? <p style={{ margin: "6px 0 0", lineHeight: 1.6, whiteSpace: "pre-line" }}>{r.body}</p> : null}
                {r.owner_reply ? (
                  <div
                    style={{
                      margin: "10px 0 0 14px",
                      padding: "8px 12px",
                      borderLeft: "3px solid rgba(255,255,255,0.25)",
                      background: "rgba(255,255,255,0.04)",
                      borderRadius: 6,
                    }}
                  >
                    <p style={{ margin: 0, fontSize: 13, opacity: 0.7 }}>{c.ownerReply}</p>
                    <p style={{ margin: "4px 0 0", lineHeight: 1.6, whiteSpace: "pre-line" }}>{r.owner_reply}</p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
