import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { COUNTRIES, CITIES, type CountryDefinition } from "@/data/geography";
import { MARINAS, getMarinaDescription } from "@/data/marinas";
import { getRentalType, RENTAL_TYPES, type RentalTypeDefinition } from "@/data/rental-types";
import { isLang, LANGS, type Lang } from "@/i18n";
import { absoluteSiteUrl, breadcrumbJsonLd, webPageJsonLd, SITE_URL } from "@/lib/seo-jsonld";
import { cityNameFor, countryInFor, countryNameFor, typeNamesFor } from "@/lib/geoNames";

type Props = {
  params: Promise<{
    lang: string;
    slug: string;
    type: string;
  }>;
};

function getCountry(slug: string): CountryDefinition | null {
  return COUNTRIES.find((country) => country.slug === slug) ?? null;
}

function countryRentPath(lang: Lang, countrySlug: string, typeSlug: string): string {
  return `/${lang}/country/${countrySlug}/rent/${typeSlug}`;
}

function languageAlternates(countrySlug: string, typeSlug: string) {
  return Object.fromEntries(
    LANGS.map((lang) => [lang, `${SITE_URL}${countryRentPath(lang, countrySlug, typeSlug)}`])
  );
}

function getCountryCities(countrySlug: string) {
  return CITIES.filter((city) => city.countrySlug === countrySlug);
}

function getCountryMarinas(countrySlug: string) {
  const marinaSlugs = new Set(
    getCountryCities(countrySlug).flatMap((city) => city.marinaSlugs)
  );

  return MARINAS.filter((marina) => marinaSlugs.has(marina.slug));
}

type Names = {
  country: string;
  countryIn: string;
  plural: string;
  seo: string;
  lower: string;
};

function namesFor(country: CountryDefinition, rentalType: RentalTypeDefinition, lang: Lang): Names {
  const type = typeNamesFor(rentalType.slug, lang, {
    plural: rentalType.pluralTitle,
    seo: rentalType.seoLabel,
    lower: rentalType.descriptionLabel,
  });
  return {
    country: countryNameFor(country.slug, country.title, lang),
    countryIn: countryInFor(country.slug, country.title, lang),
    ...type,
  };
}

function pageCopy(lang: Lang, n: Names) {
  if (lang === "ru") {
    return {
      notFound: "Страница не найдена | Sharmar",
      home: "Главная",
      title: `${n.seo} ${n.countryIn} | Sharmar`,
      description: `${n.plural} ${n.countryIn}: города и марины, где можно выбрать лодку, посмотреть цены и свободные даты.`,
      back: `Назад: ${n.country}`,
      kicker: "Аренда по категории",
      h1: `${n.plural} ${n.countryIn}`,
      intro: `${n.seo} ${n.countryIn}: выберите город или марину. Цены и свободные даты — на странице каждой лодки.`,
      viewCountry: `Страница: ${n.country}`,
      viewGeneral: `Все: ${n.plural.toLowerCase()}`,
      citiesTitle: `Города ${n.countryIn}`,
      citiesText: "Страницы категории по городам.",
      cityCard: (city: string) => `${n.plural} в городе ${city}`,
      cityCardText: (city: string) => `Лодки этой категории у марин города ${city}.`,
      viewCity: "Открыть",
      marinasTitle: "Марины",
      marinasText: "Марины и точки отправления в этой стране.",
      viewMarina: "Открыть марину",
    };
  }
  if (lang === "me") {
    return {
      notFound: "Stranica nije pronađena | Sharmar",
      home: "Početna",
      title: `${n.seo} ${n.countryIn} | Sharmar`,
      description: `${n.plural} ${n.countryIn}: gradovi i marine gdje možete izabrati plovilo, pogledati cijene i slobodne termine.`,
      back: `Nazad: ${n.country}`,
      kicker: "Najam po kategoriji",
      h1: `${n.plural} ${n.countryIn}`,
      intro: `${n.seo} ${n.countryIn}: izaberite grad ili marinu. Cijene i slobodni termini su na stranici svakog plovila.`,
      viewCountry: `Stranica: ${n.country}`,
      viewGeneral: `Sve: ${n.plural.toLowerCase()}`,
      citiesTitle: `Gradovi ${n.countryIn}`,
      citiesText: "Stranice kategorije po gradovima.",
      cityCard: (city: string) => `${n.plural} — ${city}`,
      cityCardText: (city: string) => `Plovila ove kategorije u marinama grada ${city}.`,
      viewCity: "Otvori",
      marinasTitle: "Marine",
      marinasText: "Marine i polazne tačke u ovoj državi.",
      viewMarina: "Otvori marinu",
    };
  }
  return {
    notFound: "Rental page not found | Sharmar",
    home: "Home",
    title: `${n.seo} ${n.countryIn} | Sharmar`,
    description: `${n.plural} ${n.countryIn}: cities and marinas where you can choose a boat and check prices and free dates.`,
    back: `Back to ${n.country}`,
    kicker: "Rentals by category",
    h1: `${n.plural} ${n.countryIn}`,
    intro: `Choose a city or marina to see ${n.lower} ${n.countryIn}. Prices and free dates are on each boat page.`,
    viewCountry: `View ${n.country}`,
    viewGeneral: `All ${n.plural.toLowerCase()}`,
    citiesTitle: `Cities ${n.countryIn}`,
    citiesText: "Category pages by city.",
    cityCard: (city: string) => `${n.plural} in ${city}`,
    cityCardText: (city: string) => `Boats of this category at the marinas of ${city}.`,
    viewCity: "Open",
    marinasTitle: "Marinas",
    marinasText: "Marinas and departure points in this country.",
    viewMarina: "View marina",
  };
}

export function generateStaticParams() {
  return LANGS.flatMap((lang) =>
    COUNTRIES.flatMap((country) =>
      RENTAL_TYPES.map((rentalType) => ({
        lang,
        slug: country.slug,
        type: rentalType.slug,
      }))
    )
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang, slug, type } = await params;
  const country = getCountry(slug);
  const rentalType = getRentalType(type);

  if (!isLang(rawLang) || !country || !rentalType) {
    return {
      title: "Rental page not found | Sharmar",
    };
  }

  const canonical = `${SITE_URL}${countryRentPath(rawLang, country.slug, rentalType.slug)}`;
  const copy = pageCopy(rawLang, namesFor(country, rentalType, rawLang));
  const title = copy.title;
  const description = copy.description;

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        ...languageAlternates(country.slug, rentalType.slug),
        "x-default": `${SITE_URL}${countryRentPath("en", country.slug, rentalType.slug)}`,
      },
    },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function CountryRentTypePage({ params }: Props) {
  const { lang: rawLang, slug, type } = await params;

  if (!isLang(rawLang)) notFound();

  const lang = rawLang;
  const country = getCountry(slug);
  const rentalType = getRentalType(type);

  if (!country || !rentalType) notFound();

  const cities = getCountryCities(country.slug);
  const marinas = getCountryMarinas(country.slug);
  const pageUrl = absoluteSiteUrl(countryRentPath(lang, country.slug, rentalType.slug));
  const names = namesFor(country, rentalType, lang);
  const copy = pageCopy(lang, names);
  const title = copy.title;
  const description = copy.description;
  const jsonLd = [
    webPageJsonLd({
      url: pageUrl,
      name: title,
      description,
    }),
    breadcrumbJsonLd([
      { name: copy.home, url: absoluteSiteUrl(`/${lang}`) },
      { name: names.country, url: absoluteSiteUrl(`/${lang}/country/${country.slug}`) },
      { name: names.plural, url: pageUrl },
    ]),
  ];

  return (
    <main className="main">
      {jsonLd.map((data, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
        />
      ))}

      <div className="container geo-page rent-geo-page">
        <Link className="backlink" href={`/${lang}/country/${country.slug}`}>
          {copy.back}
        </Link>

        <section className="geo-hero">
          <p className="kicker">{copy.kicker}</p>
          <h1>{copy.h1}</h1>
          <p>{copy.intro}</p>
          <div className="geo-actions">
            <Link href={`/${lang}/country/${country.slug}`}>{copy.viewCountry}</Link>
            <Link href={`/${lang}/rent/${rentalType.slug}`}>{copy.viewGeneral}</Link>
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-rent-cities-title">
          <div className="geo-section-head">
            <h2 id="country-rent-cities-title">{copy.citiesTitle}</h2>
            <p>{copy.citiesText}</p>
          </div>

          <div className="geo-grid">
            {cities.map((city) => {
              const cityName = cityNameFor(city.slug, city.title, lang);
              return (
                <Link key={city.slug} className="geo-card" href={`/${lang}/city/${city.slug}/rent/${rentalType.slug}`}>
                  <p className="kicker">{names.country}</p>
                  <h3>{copy.cityCard(cityName)}</h3>
                  <p>{copy.cityCardText(cityName)}</p>
                  <span>{copy.viewCity}</span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-rent-marinas-title">
          <div className="geo-section-head">
            <h2 id="country-rent-marinas-title">{copy.marinasTitle}</h2>
            <p>{copy.marinasText}</p>
          </div>

          <div className="geo-grid">
            {marinas.map((marina) => (
              <Link key={marina.slug} className="geo-card compact-card" href={`/${lang}/marina/${marina.slug}`}>
                <p className="kicker">{cityNameFor(marina.city.toLowerCase().replace(/\s+/g, "-"), marina.city, lang)}</p>
                <h3>{marina.title}</h3>
                <p>{getMarinaDescription(marina, lang)}</p>
                <span>{copy.viewMarina}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <style>{`
        .geo-page {
          padding-bottom: 64px;
        }

        .geo-hero {
          margin-top: 22px;
          max-width: 920px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 24px;
          padding: 28px;
          background: linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.035));
          box-shadow: 0 24px 70px rgba(0,0,0,0.22);
        }

        .geo-hero h1 {
          margin: 8px 0 0;
          font-size: clamp(34px, 7vw, 64px);
          line-height: 0.98;
          letter-spacing: 0;
        }

        .geo-hero p {
          max-width: 760px;
          margin: 18px 0 0;
          color: rgba(255, 255, 255, 0.74);
          font-size: 18px;
          line-height: 1.55;
        }

        .geo-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 22px;
        }

        .geo-actions a,
        .geo-card span {
          display: inline-flex;
          width: fit-content;
          border: 1px solid rgba(255,255,255,0.18);
          border-radius: 12px;
          padding: 9px 12px;
          background: rgba(255,255,255,0.08);
          color: inherit;
          font-size: 13px;
          font-weight: 800;
          text-decoration: none;
        }

        .geo-section {
          margin-top: 28px;
          max-width: 1100px;
        }

        .geo-section-head {
          margin-bottom: 14px;
        }

        .geo-section-head h2 {
          margin: 0;
          line-height: 1.15;
        }

        .geo-section-head p {
          max-width: 720px;
          margin: 10px 0 0;
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        .geo-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .geo-card {
          display: flex;
          min-height: 235px;
          flex-direction: column;
          justify-content: space-between;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 18px;
          padding: 18px;
          background: rgba(255,255,255,0.045);
          color: inherit;
          text-decoration: none;
          transition: border-color 0.18s ease, transform 0.18s ease, background 0.18s ease;
        }

        .compact-card {
          min-height: 205px;
        }

        .geo-card:hover {
          transform: translateY(-3px);
          border-color: rgba(255, 255, 255, 0.24);
          background: rgba(255,255,255,0.06);
        }

        .geo-card h3 {
          margin: 6px 0 0;
          font-size: 24px;
          line-height: 1.15;
        }

        .geo-card p:not(.kicker) {
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        @media (max-width: 900px) {
          .geo-grid {
            grid-template-columns: 1fr 1fr;
          }
        }

        @media (max-width: 640px) {
          .geo-hero {
            padding: 20px;
            border-radius: 18px;
          }

          .geo-grid {
            grid-template-columns: 1fr;
          }

          .geo-card {
            min-height: auto;
          }
        }
      `}</style>
    </main>
  );
}
