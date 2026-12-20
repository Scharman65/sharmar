import type { Metadata } from "next";
import { fetchBoats } from "@/lib/strapi";
import { absoluteLocalizedUrl, isLang, languageAlternates, t, formatCount, type Lang } from "@/i18n";
import Link from "next/link";
import Image from "next/image";
import { DemoBoatOverlay } from "@/components/boat/DemoBoatOverlay";
import { BoatCardSpecs } from "@/components/boat/BoatCardSpecs";
import { localizedBoatType } from "@/lib/boatLabels";
import { InstantBookingBadge } from "@/components/boat/InstantBookingBadge";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ lang: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  const tr = t(lang);
  const canonical = absoluteLocalizedUrl(lang, "rent/motor");
  return {
    title: `${tr.nav.rent} · ${tr.nav.motor}`,
    description: tr.boats.subtitle,
    alternates: {
      canonical,
      languages: languageAlternates("rent/motor"),
    },
    openGraph: {
      title: `${tr.nav.rent} · ${tr.nav.motor}`,
      description: tr.boats.subtitle,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function SaleMotorPage({ params }: Props) {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  const tr = t(lang);
  const bookingFeeLabel =
    lang === "ru"
      ? "Сбор за бронирование"
      : lang === "me"
        ? "Naknada za rezervaciju"
        : "Booking fee";

  const boats = await fetchBoats(lang, {
    listingType: "rent",
    vesselType: "motorboat",
  });

  return (
    <main className="main">
      <div className="container">
        <div className="page-top">
          <h1 className="h1">
            {tr.nav.rent} · {tr.nav.motor}
          </h1>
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

                    {b.instant_booking ? (
                      <div className="badges">
                        <InstantBookingBadge lang={lang} />
                      </div>
                    ) : null}


                    {b.deposit && (
                      <p className="card-sub">
                        <span>{bookingFeeLabel} €{b.deposit}</span>
                      </p>
                    )}

                    <div className="card-bottom">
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
