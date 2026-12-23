import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { COUNTRIES, CITIES, type CountryDefinition } from "@/data/geography";
import { MARINAS, getMarinaDescription } from "@/data/marinas";
import { RENTAL_TYPES } from "@/data/rental-types";
import { isLang, LANGS, type Lang } from "@/i18n";
import { absoluteSiteUrl, breadcrumbJsonLd, faqJsonLd, itemListJsonLd, webPageJsonLd, SITE_URL } from "@/lib/seo-jsonld";
import { cityNameFor, countryInFor, countryNameFor, typeNamesFor } from "@/lib/geoNames";

type Props = {
  params: Promise<{
    lang: string;
    slug: string;
  }>;
};

function getCountry(slug: string): CountryDefinition | null {
  return COUNTRIES.find((country) => country.slug === slug) ?? null;
}

function countryPath(lang: Lang, slug: string): string {
  return `/${lang}/country/${slug}`;
}

function languageAlternates(slug: string) {
  return Object.fromEntries(
    LANGS.map((lang) => [lang, `${SITE_URL}${countryPath(lang, slug)}`])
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


// Country texts per language. Only active countries (see data/geography.ts) are shown.
const COUNTRY_TEXT: Record<string, Record<Lang, { description: string; seoTitle: string; seoDescription: string }>> = {
  montenegro: {
    en: {
      description: "Boat and yacht rentals across Montenegro: Porto Montenegro, Budva, the Bay of Kotor and the rest of the coast.",
      seoTitle: "Yacht and boat rentals in Montenegro | Sharmar",
      seoDescription: "Motor yachts, catamarans and sailing boats for rent in Montenegro, by city and marina, with prices and free dates.",
    },
    ru: {
      description: "Аренда лодок и яхт по всей Черногории: Порто Монтенегро, Будва, Бока-Которский залив и всё побережье.",
      seoTitle: "Аренда яхт и лодок в Черногории | Sharmar",
      seoDescription: "Моторные яхты, катамараны и парусные лодки в аренду в Черногории — по городам и маринам, с ценами и свободными датами.",
    },
    me: {
      description: "Najam plovila i jahti širom Crne Gore: Porto Montenegro, Budva, Bokokotorski zaliv i cijela obala.",
      seoTitle: "Najam jahti i plovila u Crnoj Gori | Sharmar",
      seoDescription: "Motorne jahte, katamarani i jedrilice za najam u Crnoj Gori — po gradovima i marinama, sa cijenama i slobodnim terminima.",
    },
  },
};

function countryTexts(country: CountryDefinition, lang: Lang) {
  return COUNTRY_TEXT[country.slug]?.[lang] ?? {
    description: country.description,
    seoTitle: country.seoTitle,
    seoDescription: country.seoDescription,
  };
}

function pageCopy(lang: Lang, where: string) {
  if (lang === "ru") {
    return {
      back: "Назад ко всем маринам",
      kicker: "Направление",
      h1: `Аренда яхт и марины ${where}`,
      exploreAll: "Все марины",
      listBoat: `Разместить лодку ${where}`,
      citiesTitle: `Города ${where}`,
      citiesText: "Выберите город, чтобы посмотреть его марины и лодки.",
      viewCity: "Открыть город",
      marinasTitle: `Марины ${where}`,
      marinasText: "Марины и точки отправления.",
      viewMarina: "Открыть марину",
      rentalsTitle: `Аренда по типу лодки ${where}`,
      rentalsText: "Моторные яхты, катамараны и парусные лодки.",
      faqTitle: "Частые вопросы",
      faqText: "Коротко о направлениях, маринах и лодках.",
      home: "Главная",
      and: "и",
      noCities: "пока нет городов",
      noMarinas: "пока нет марин",
      faq: (cities: string, marinas: string) => [
        { question: `Какие направления есть ${where}?`, answer: `Города: ${cities}. Марины: ${marinas}.` },
        { question: "Можно ли выбрать марину по городу?", answer: `Да. На странице каждого города (${cities}) собраны его марины и лодки.` },
        { question: "Где смотреть цены и свободные даты?", answer: "На странице каждой лодки: там же календарь и отправка заявки." },
      ],
    };
  }

  if (lang === "me") {
    return {
      back: "Nazad na sve marine",
      kicker: "Destinacija",
      h1: `Najam jahti i marine ${where}`,
      exploreAll: "Sve marine",
      listBoat: `Objavite plovilo ${where}`,
      citiesTitle: `Gradovi ${where}`,
      citiesText: "Izaberite grad da vidite njegove marine i plovila.",
      viewCity: "Otvori grad",
      marinasTitle: `Marine ${where}`,
      marinasText: "Marine i polazne tačke.",
      viewMarina: "Otvori marinu",
      rentalsTitle: `Najam po tipu plovila ${where}`,
      rentalsText: "Motorne jahte, katamarani i jedrilice.",
      faqTitle: "Česta pitanja",
      faqText: "Ukratko o destinacijama, marinama i plovilima.",
      home: "Početna",
      and: "i",
      noCities: "još nema gradova",
      noMarinas: "još nema marina",
      faq: (cities: string, marinas: string) => [
        { question: `Koje destinacije postoje ${where}?`, answer: `Gradovi: ${cities}. Marine: ${marinas}.` },
        { question: "Mogu li birati marinu po gradu?", answer: `Da. Na stranici svakog grada (${cities}) su njegove marine i plovila.` },
        { question: "Gdje su cijene i slobodni termini?", answer: "Na stranici svakog plovila: tamo su i kalendar i slanje zahtjeva." },
      ],
    };
  }

  return {
    back: "Back to all marinas",
    kicker: "Destination",
    h1: `Yacht rentals and marinas ${where}`,
    exploreAll: "All marinas",
    listBoat: `List a boat ${where}`,
    citiesTitle: `Cities ${where}`,
    citiesText: "Choose a city to see its marinas and boats.",
    viewCity: "View city",
    marinasTitle: `Marinas ${where}`,
    marinasText: "Marinas and departure points.",
    viewMarina: "View marina",
    rentalsTitle: `Rentals by boat type ${where}`,
    rentalsText: "Motor yachts, catamarans and sailing boats.",
    faqTitle: "FAQ",
    faqText: "Short answers about destinations, marinas and boats.",
    home: "Home",
    and: "and",
    noCities: "no cities yet",
    noMarinas: "no marinas yet",
    faq: (cities: string, marinas: string) => [
      { question: `Which destinations are listed ${where}?`, answer: `Cities: ${cities}. Marinas: ${marinas}.` },
      { question: "Can I choose a marina by city?", answer: `Yes. Each city page (${cities}) groups its marinas and boats.` },
      { question: "Where are prices and free dates?", answer: "On each boat page, together with the calendar and the request form." },
    ],
  };
}

function formatTitleList(items: string[], emptyText: string, and: string): string {
  if (items.length === 0) return emptyText;
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`;
}

export function generateStaticParams() {
  return LANGS.flatMap((lang) =>
    COUNTRIES.map((country) => ({
      lang,
      slug: country.slug,
    }))
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang, slug } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const country = getCountry(slug);

  if (!country) {
    return {
      title: "Country not found | Sharmar",
    };
  }

  const canonical = `${SITE_URL}${countryPath(lang, country.slug)}`;
  const texts = countryTexts(country, lang);

  return {
    title: texts.seoTitle,
    description: texts.seoDescription,
    alternates: {
      canonical,
      languages: {
        ...languageAlternates(country.slug),
        "x-default": `${SITE_URL}${countryPath("en", country.slug)}`,
      },
    },
    openGraph: {
      title: texts.seoTitle,
      description: texts.seoDescription,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function CountryPage({ params }: Props) {
  const { lang: rawLang, slug } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const country = getCountry(slug);

  if (!country) notFound();

  const where = countryInFor(country.slug, country.title, lang);
  const countryName = countryNameFor(country.slug, country.title, lang);
  const texts = countryTexts(country, lang);
  const copy = pageCopy(lang, where);

  const cities = getCountryCities(country.slug);
  const marinas = getCountryMarinas(country.slug);
  const countryUrl = absoluteSiteUrl(countryPath(lang, country.slug));
  const cityList = formatTitleList(
    cities.map((city) => cityNameFor(city.slug, city.title, lang)),
    copy.noCities,
    copy.and
  );
  const marinaList = formatTitleList(
    marinas.map((marina) => marina.title),
    copy.noMarinas,
    copy.and
  );
  const faqItems = copy.faq(cityList, marinaList);
  const jsonLd = [
    webPageJsonLd({
      url: countryUrl,
      name: texts.seoTitle,
      description: texts.seoDescription,
    }),
    breadcrumbJsonLd([
      { name: copy.home, url: absoluteSiteUrl(`/${lang}`) },
      { name: countryName, url: countryUrl },
    ]),
    itemListJsonLd(
      cities.map((city) => ({
        name: cityNameFor(city.slug, city.title, lang),
        url: absoluteSiteUrl(`/${lang}/city/${city.slug}`),
      }))
    ),
    faqJsonLd(faqItems),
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
      <div className="container geo-page">
        <Link className="backlink" href={`/${lang}/marinas`}>
          {copy.back}
        </Link>

        <section className="geo-hero">
          <p className="kicker">{copy.kicker}</p>
          <h1>{copy.h1}</h1>
          <p>{texts.description}</p>
          <div className="geo-actions">
            <Link href={`/${lang}/marinas`}>{copy.exploreAll}</Link>
            <Link href={`/${lang}/owners/${country.slug}`}>{copy.listBoat}</Link>
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-cities-title">
          <div className="geo-section-head">
            <h2 id="country-cities-title">{copy.citiesTitle}</h2>
            <p>{copy.citiesText}</p>
          </div>

          <div className="geo-grid">
            {cities.map((city) => (
              <Link key={city.slug} className="geo-card" href={`/${lang}/city/${city.slug}`}>
                <p className="kicker">{countryName}</p>
                <h3>{cityNameFor(city.slug, city.title, lang)}</h3>
                <span>{copy.viewCity}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-marinas-title">
          <div className="geo-section-head">
            <h2 id="country-marinas-title">{copy.marinasTitle}</h2>
            <p>{copy.marinasText}</p>
          </div>

          <div className="geo-grid">
            {marinas.map((marina) => (
              <Link key={marina.slug} className="geo-card" href={`/${lang}/marina/${marina.slug}`}>
                <p className="kicker">{cityNameFor(marina.city.toLowerCase().replace(/\s+/g, "-"), marina.city, lang)}</p>
                <h3>{marina.title}</h3>
                <p>{getMarinaDescription(marina, lang)}</p>
                <span>{copy.viewMarina}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-rent-title">
          <div className="geo-section-head">
            <h2 id="country-rent-title">{copy.rentalsTitle}</h2>
            <p>{copy.rentalsText}</p>
          </div>

          <div className="rent-grid">
            {RENTAL_TYPES.map((rentalType) => (
              <Link key={rentalType.slug} href={`/${lang}/country/${country.slug}/rent/${rentalType.slug}`}>
                {typeNamesFor(rentalType.slug, lang, { plural: rentalType.pluralTitle, seo: rentalType.seoLabel, lower: rentalType.descriptionLabel }).plural}
              </Link>
            ))}
          </div>
        </section>

        <section className="geo-section" aria-labelledby="country-faq-title">
          <div className="geo-section-head">
            <h2 id="country-faq-title">{copy.faqTitle}</h2>
            <p>{copy.faqText}</p>
          </div>

          <div className="geo-faq-grid">
            {faqItems.map((item) => (
              <article key={item.question} className="geo-faq-card">
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
              </article>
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
          letter-spacing: -0.05em;
        }

        .geo-hero p {
          max-width: 720px;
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

        .geo-grid,
        .rent-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .geo-card,
        .rent-grid a {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 18px;
          background: rgba(255,255,255,0.045);
          color: inherit;
          text-decoration: none;
          transition: border-color 0.18s ease, transform 0.18s ease, background 0.18s ease;
        }

        .geo-card {
          display: flex;
          min-height: 235px;
          flex-direction: column;
          justify-content: space-between;
          padding: 18px;
        }

        .rent-grid a {
          padding: 18px;
          font-weight: 800;
        }

        .geo-card:hover,
        .rent-grid a:hover {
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

        .geo-faq-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .geo-faq-card {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 16px;
          padding: 16px;
          background: rgba(255,255,255,0.045);
        }

        .geo-faq-card h3 {
          margin: 0;
          font-size: 16px;
          line-height: 1.35;
        }

        .geo-faq-card p {
          margin: 10px 0 0;
          color: rgba(255, 255, 255, 0.72);
          font-size: 14px;
          line-height: 1.6;
        }

        @media (max-width: 900px) {
          .geo-grid,
          .rent-grid,
          .geo-faq-grid {
            grid-template-columns: 1fr 1fr;
          }
        }

        @media (max-width: 640px) {
          .geo-hero {
            padding: 20px;
            border-radius: 18px;
          }

          .geo-grid,
          .rent-grid,
          .geo-faq-grid {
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
