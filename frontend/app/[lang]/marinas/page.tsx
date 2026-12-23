import Link from "next/link";
import type { Metadata } from "next";
import { COUNTRIES, CITIES } from "@/data/geography";
import { MARINAS, getMarinaDescription } from "@/data/marinas";
import { absoluteLocalizedUrl, languageAlternates, normalizeLang, type Lang } from "@/i18n";
import { cityNameFor, countryNameFor } from "@/lib/geoNames";

type Props = {
  params: Promise<{ lang: string }>;
};

function pageCopy(lang: Lang) {
  if (lang === "ru") {
    return {
      title: "Марины Черногории — аренда яхт и лодок | Sharmar",
      description:
        "Марины Черногории: Порто Монтенегро, Будва, Котор, Бар, Херцег-Нови и другие. Лодки и яхты в аренду у каждой марины.",
      eyebrow: "Марины Черногории",
      heroTitle: "Аренда яхт и лодок в маринах Черногории",
      heroText:
        "Выберите марину, чтобы посмотреть лодки, маршруты, цены и свободные даты.",
      featuredTitle: "Марины",
      featuredText: "Марины и точки отправления на побережье Черногории.",
      exploreMarina: "Открыть марину",
      geographyTitle: "По городам",
      geographyText: "Страница страны и города побережья.",
    };
  }

  if (lang === "me") {
    return {
      title: "Marine Crne Gore — najam jahti i plovila | Sharmar",
      description:
        "Marine Crne Gore: Porto Montenegro, Budva, Kotor, Bar, Herceg Novi i druge. Plovila i jahte za najam u svakoj marini.",
      eyebrow: "Marine Crne Gore",
      heroTitle: "Najam jahti i plovila u marinama Crne Gore",
      heroText:
        "Izaberite marinu da vidite plovila, rute, cijene i slobodne termine.",
      featuredTitle: "Marine",
      featuredText: "Marine i polazne tačke na crnogorskoj obali.",
      exploreMarina: "Otvori marinu",
      geographyTitle: "Po gradovima",
      geographyText: "Stranica države i gradovi na obali.",
    };
  }

  return {
    title: "Marinas in Montenegro — yacht and boat rentals | Sharmar",
    description:
      "Marinas in Montenegro: Porto Montenegro, Budva, Kotor, Bar, Herceg Novi and more. Boats and yachts for rent at each marina.",
    eyebrow: "Marinas in Montenegro",
    heroTitle: "Yacht and boat rentals in Montenegro's marinas",
    heroText:
      "Choose a marina to see boats, routes, prices and free dates.",
    featuredTitle: "Marinas",
    featuredText: "Marinas and departure points on the Montenegrin coast.",
    exploreMarina: "Explore marina",
    geographyTitle: "By city",
    geographyText: "The country page and coastal cities.",
  };
}


export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang = normalizeLang(raw);
  const canonical = absoluteLocalizedUrl(lang, "marinas");
  const copy = pageCopy(lang);

  return {
    title: copy.title,
    description: copy.description,
    alternates: {
      canonical,
      languages: languageAlternates("marinas"),
    },
    openGraph: {
      title: copy.title,
      description: copy.description,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function MarinasIndexPage({ params }: Props) {
  const { lang: raw } = await params;
  const lang = normalizeLang(raw);
  const copy = pageCopy(lang);

  return (
    <main className="main">
      <div className="container marina-index-page">
        <div className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              {copy.eyebrow}
            </div>

            <h1>
              {copy.heroTitle}
            </h1>

            <p>
              {copy.heroText}
            </p>
          </div>
        </div>

        <section className="marina-section">
          <div className="section-head">
            <h2>{copy.featuredTitle}</h2>

            <p>
              {copy.featuredText}
            </p>
          </div>

          <div className="marina-grid">
            {MARINAS.map((marina) => (
              <Link
                key={marina.slug}
                href={`/${lang}/marina/${marina.slug}`}
                className="marina-card"
              >
                <div className="card-top">
                  <div className="country">
                    {countryNameFor(marina.country.toLowerCase(), marina.country, lang)}
                  </div>

                  <h3>{marina.title}</h3>

                  <div className="location">
                    {cityNameFor(marina.city.toLowerCase().replace(/\s+/g, "-"), marina.city, lang)}
                  </div>
                </div>

                <p>
                  {getMarinaDescription(marina, lang)}
                </p>

                <div className="card-footer">
                  <span>
                    {copy.exploreMarina}
                  </span>

                  <span>
                    →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="marina-section">
          <div className="section-head">
            <h2>{copy.geographyTitle}</h2>

            <p>
              {copy.geographyText}
            </p>
          </div>

          <div className="geo-link-grid">
            {COUNTRIES.map((country) => (
              <Link
                key={country.slug}
                href={`/${lang}/country/${country.slug}`}
                className="geo-link"
              >
                {countryNameFor(country.slug, country.title, lang)}
              </Link>
            ))}

            {CITIES.map((city) => (
              <Link
                key={city.slug}
                href={`/${lang}/city/${city.slug}`}
                className="geo-link"
              >
                {cityNameFor(city.slug, city.title, lang)}
              </Link>
            ))}
          </div>
        </section>
      </div>

      <style>{`
        .marina-index-page {
          padding-bottom: 64px;
        }

        .hero {
          padding: 32px 0 18px;
        }

        .hero-copy {
          max-width: 860px;
        }

        .eyebrow {
          font-size: 13px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          opacity: 0.72;
          margin-bottom: 12px;
        }

        h1 {
          margin: 0;
          font-size: 48px;
          line-height: 1.05;
        }

        .hero p {
          margin-top: 18px;
          font-size: 18px;
          line-height: 1.6;
          opacity: 0.82;
          max-width: 720px;
        }

        .marina-section {
          margin-top: 34px;
        }

        .section-head {
          margin-bottom: 20px;
        }

        .section-head h2 {
          margin: 0;
          font-size: 28px;
        }

        .section-head p {
          margin-top: 10px;
          opacity: 0.74;
          max-width: 720px;
          line-height: 1.5;
        }

        .marina-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 18px;
        }

        .geo-link-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }

        .geo-link {
          border: 1px solid rgba(255,255,255,0.14);
          border-radius: 12px;
          padding: 10px 13px;
          background: rgba(255,255,255,0.05);
          color: inherit;
          font-size: 13px;
          font-weight: 800;
          text-decoration: none;
        }

        .geo-link:hover {
          border-color: rgba(255,255,255,0.24);
          background: rgba(255,255,255,0.08);
        }

        .marina-card {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: 260px;
          padding: 22px;
          border-radius: 22px;
          border: 1px solid rgba(255,255,255,0.10);
          background: rgba(255,255,255,0.04);
          text-decoration: none;
          color: inherit;
          transition:
            transform 0.18s ease,
            border-color 0.18s ease,
            background 0.18s ease;
        }

        .marina-card:hover {
          transform: translateY(-4px);
          border-color: rgba(255,255,255,0.22);
          background: rgba(255,255,255,0.06);
        }

        .country {
          font-size: 12px;
          text-transform: uppercase;
          opacity: 0.66;
          letter-spacing: 0.08em;
          margin-bottom: 14px;
        }

        .marina-card h3 {
          margin: 0;
          font-size: 24px;
          line-height: 1.15;
        }

        .location {
          margin-top: 8px;
          opacity: 0.7;
        }

        .marina-card p {
          margin: 18px 0;
          line-height: 1.6;
          opacity: 0.84;
        }

        .card-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-weight: 600;
        }

        @media (max-width: 980px) {
          .marina-grid {
            grid-template-columns: 1fr 1fr;
          }

          h1 {
            font-size: 40px;
          }
        }

        @media (max-width: 720px) {
          .marina-grid {
            grid-template-columns: 1fr;
          }

          h1 {
            font-size: 34px;
          }

          .hero p {
            font-size: 16px;
          }

          .marina-card {
            min-height: auto;
          }
        }
      `}</style>
    </main>
  );
}
