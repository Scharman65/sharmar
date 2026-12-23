import Link from "next/link";
import Image from "next/image";
import { DemoBoatOverlay } from "@/components/boat/DemoBoatOverlay";
import { BoatCardSpecs } from "@/components/boat/BoatCardSpecs";
import { localizedBoatType } from "@/lib/boatLabels";
import { InstantBookingBadge } from "@/components/boat/InstantBookingBadge";
import type { Metadata } from "next";
import { fetchBoats } from "@/lib/strapi";
import { absoluteLocalizedUrl, languageAlternates, normalizeLang, t, formatCount } from "@/i18n";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ lang: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang = normalizeLang(raw);
  const tr = t(lang);
  const canonical = absoluteLocalizedUrl(lang, "boats");

  return {
    title: tr.nav.boats,
    description: tr.boats.subtitle,
    alternates: {
      canonical,
      languages: languageAlternates("boats"),
    },
    openGraph: {
      title: tr.nav.boats,
      description: tr.boats.subtitle,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function BoatsPage({ params }: Props) {
  const { lang: raw } = await params;
  const lang = normalizeLang(raw);
  const tr = t(lang);

  const boats = await fetchBoats(lang);

  return (
    <main className="main">
      <div className="container">
        <div className="page-top">
          <h1 className="h1">{tr.nav.boats}</h1>
          <p className="kicker">{formatCount(lang, boats.length)}</p>
        </div>

        {boats.length === 0 ? (
          <p className="kicker">{tr.boats.empty}</p>
        ) : (
          <ul className="grid" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {boats.map((b) => (
              <li key={b.id} className="card">
                <Link className="card-link" href={`/${lang}/boats/${encodeURIComponent(b.slug ?? String(b.id))}`}>
                  {b.cover?.url ? (
                    <div className="card-media">
                      <Image
                        src={b.cover.url}
                        alt={b.cover.alternativeText ?? b.title ?? "Boat"}
                        fill
                        sizes="(max-width: 900px) 100vw, 900px"
                        style={{ objectFit: "cover" }}
                      />
                      {b.isDemo ? <DemoBoatOverlay /> : null}
                    </div>
                  ) : (
                    <div className="card-media">{b.isDemo ? <DemoBoatOverlay /> : null}</div>
                  )}

                  <div className="card-body">
                    <h3 className="card-title">{b.title ?? `Boat #${b.id}`}</h3>

                    <p className="card-sub">
                      <span>{tr.boat.type}: {localizedBoatType(b.boat_type, lang)}</span>
                      <span>·</span>
                      <span>{tr.boat.capacity}: {b.capacity ?? "—"}</span>
                    </p>

                    <BoatCardSpecs boat={b} lang={lang} />

                    {b.verified_listing || b.featured_listing || b.instant_booking || b.purposes?.length ? (
                      <div className="badges">
                        {b.verified_listing ? (
                          <span className="badge">✓ {tr.boat.verified_listing}</span>
                        ) : null}

                        {b.featured_listing ? (
                          <span className="badge">★ {tr.boat.featured_listing}</span>
                        ) : null}

                        {b.listing_type === "rent" && b.instant_booking ? (
                          <InstantBookingBadge lang={lang} />
                        ) : null}


                        {b.purposes?.map((p) => (
                          <span className="badge" key={p.id}>
                            {p.title ?? `Purpose #${p.id}`}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <div className="card-bottom">
                      <span className="kicker">
                        {b.license_required ? tr.boat.license_required : tr.boat.license_not_required}
                        {" · "}
                        {b.skipper_available ? tr.boat.skipper_available : tr.boat.skipper_not_available}
                      </span>
                      <span className="pill">{tr.boat.view_details} →</span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
