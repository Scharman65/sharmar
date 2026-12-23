import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CITIES, COUNTRIES, type CountryDefinition } from "@/data/geography";
import { MARINAS, getMarinaDescription } from "@/data/marinas";
import { isLang, LANGS, type Lang } from "@/i18n";
import { absoluteSiteUrl, breadcrumbJsonLd, faqJsonLd, webPageJsonLd, SITE_URL } from "@/lib/seo-jsonld";
import { cityNameFor, countryInFor, countryNameFor } from "@/lib/geoNames";



type CountryPageCopy = {
  backToOwners: string;
  ownerDashboard: string;
  ownerBenefits: string;
  addBoat: string;
  faqTitle: string;
  cityMarinaLinks: string;
  startListing: string;
};

const COUNTRY_COPY: Record<Lang, CountryPageCopy> = {
  en: {
    backToOwners: "Back to owners",
    ownerDashboard: "Owner dashboard",
    ownerBenefits: "Owner benefits",
    addBoat: "Add boat",
    faqTitle: "FAQ",
    cityMarinaLinks: "City and marina links",
    startListing: "Start with the right listing type",
  },
  ru: {
    backToOwners: "Назад к владельцам",
    ownerDashboard: "Кабинет владельца",
    ownerBenefits: "Преимущества для владельцев",
    addBoat: "Добавить лодку",
    faqTitle: "Вопросы и ответы",
    cityMarinaLinks: "Города и марины",
    startListing: "Начните с правильного типа размещения",
  },
  me: {
    backToOwners: "Nazad na vlasnike",
    ownerDashboard: "Panel vlasnika",
    ownerBenefits: "Prednosti za vlasnike",
    addBoat: "Dodajte plovilo",
    faqTitle: "FAQ",
    cityMarinaLinks: "Gradovi i marine",
    startListing: "Počnite sa odgovarajućim tipom oglasa",
  },
};

function getCountryCopy(lang: Lang): CountryPageCopy {
  return COUNTRY_COPY[lang] ?? COUNTRY_COPY.en;
}


type Props = {
  params: Promise<{
    lang: string;
    country: string;
  }>;
};

function getCountry(slug: string): CountryDefinition | null {
  return COUNTRIES.find((country) => country.slug === slug) ?? null;
}

function ownerCountryPath(lang: Lang, countrySlug: string): string {
  return `/${lang}/owners/${countrySlug}`;
}

function languageAlternates(countrySlug: string) {
  return Object.fromEntries(
    LANGS.map((lang) => [lang, `${SITE_URL}${ownerCountryPath(lang, countrySlug)}`])
  );
}

function getCountryCities(countrySlug: string) {
  return CITIES.filter((city) => city.countrySlug === countrySlug);
}

function getCountryMarinas(countrySlug: string) {
  const marinaSlugs = new Set(getCountryCities(countrySlug).flatMap((city) => city.marinaSlugs));

  return MARINAS.filter((marina) => marinaSlugs.has(marina.slug));
}

function inCountry(country: CountryDefinition, lang: Lang): string {
  return countryInFor(country.slug, country.title, lang);
}

function getFaqItems(country: CountryDefinition, lang: Lang) {
  const where = inCountry(country, lang);
  if (lang === "ru") {
    return [
      { question: `Как разместить лодку ${where}?`, answer: "Зарегистрируйтесь, выберите аренду или продажу, добавьте данные лодки, фото, марину и маршруты и отправьте на проверку." },
      { question: `Гарантирует ли Sharmar брони ${where}?`, answer: "Нет. Sharmar даёт объявление, видимость и заявки, но не обещает брони, трафик, загрузку или доход." },
      { question: "Как лодка связана с маринами?", answer: "Вы указываете марину лодки, и она появляется на страницах этой марины и города." },
    ];
  }
  if (lang === "me") {
    return [
      { question: `Kako da objavim plovilo ${where}?`, answer: "Registrujte se, izaberite najam ili prodaju, dodajte podatke o plovilu, fotografije, marinu i rute i pošaljite na provjeru." },
      { question: `Da li Sharmar garantuje rezervacije ${where}?`, answer: "Ne. Sharmar daje oglas, vidljivost i zahtjeve, ali ne obećava rezervacije, posjete, popunjenost ili zaradu." },
      { question: "Kako je plovilo povezano sa marinama?", answer: "Navedete marinu plovila i ono se prikazuje na stranicama te marine i grada." },
    ];
  }
  return [
    { question: `How do I list my boat ${where}?`, answer: "Register, choose rent or sale, add the boat details, photos, marina and routes, and send it for review." },
    { question: `Does Sharmar promise bookings ${where}?`, answer: "No. Sharmar provides the listing, visibility and requests, but does not promise bookings, traffic, occupancy or earnings." },
    { question: "How is my boat connected to marinas?", answer: "You choose the boat's marina, and the boat appears on the pages of that marina and city." },
  ];
}

function countryText(country: CountryDefinition, lang: Lang) {
  const name = countryNameFor(country.slug, country.title, lang);
  const where = inCountry(country, lang);
  if (lang === "ru") {
    return {
      title: `Разместите лодку ${where} | Sharmar`,
      description: `Для владельцев лодок ${where}: добавьте лодку для аренды или продажи.`,
      kicker: `Владельцам: ${name}`,
      h1: `Разместите лодку ${where}`,
      intro: `Добавьте лодку для аренды или продажи — она появится на страницах городов и марин ${where}.`,
      locationsText: "Выберите ближайшую к лодке марину — так гости найдут её по направлению.",
      benefitsText: "Что вы получаете, размещая лодку на Sharmar.",
      benefits: [
        `Лодка на страницах Sharmar ${where} на трёх языках.`,
        "Марина и город помогают гостям понять, откуда выход.",
        "Понятные заявки гостей, без обещаний дохода или броней.",
      ],
      addText: "Выберите аренду или продажу, затем добавьте данные лодки, фото, марину и маршруты.",
      addLink: "Как начать",
      faqText: `Что важно знать перед размещением ${where}.`,
      home: "Главная",
      owners: "Владельцам",
    };
  }
  if (lang === "me") {
    return {
      title: `Objavite plovilo ${where} | Sharmar`,
      description: `Za vlasnike plovila ${where}: dodajte plovilo za najam ili prodaju.`,
      kicker: `Vlasnicima: ${name}`,
      h1: `Objavite plovilo ${where}`,
      intro: `Dodajte plovilo za najam ili prodaju — prikazaće se na stranicama gradova i marina ${where}.`,
      locationsText: "Izaberite marinu najbližu plovilu — tako će ga gosti pronaći po destinaciji.",
      benefitsText: "Šta dobijate objavom plovila na Sharmar.",
      benefits: [
        `Plovilo na Sharmar stranicama ${where} na tri jezika.`,
        "Marina i grad pomažu gostima da znaju odakle se isplovljava.",
        "Jasni zahtjevi gostiju, bez obećanja zarade ili rezervacija.",
      ],
      addText: "Izaberite najam ili prodaju, zatim dodajte podatke o plovilu, fotografije, marinu i rute.",
      addLink: "Kako početi",
      faqText: `Šta je važno znati prije objave ${where}.`,
      home: "Početna",
      owners: "Vlasnici",
    };
  }
  return {
    title: `List your boat ${where} | Sharmar`,
    description: `For boat owners ${where}: add a boat for rent or sale.`,
    kicker: `Owners: ${name}`,
    h1: `List your boat ${where}`,
    intro: `Add a boat for rent or sale — it will appear on the city and marina pages ${where}.`,
    locationsText: "Choose the marina closest to your boat so guests find it by destination.",
    benefitsText: "What you get by listing your boat on Sharmar.",
    benefits: [
      `Your boat on Sharmar pages ${where} in three languages.`,
      "The marina and city show guests where the trip starts.",
      "Clear guest requests, without promises of earnings or bookings.",
    ],
    addText: "Choose rent or sale, then add the boat details, photos, marina and routes.",
    addLink: "How to start",
    faqText: `What to know before listing ${where}.`,
    home: "Home",
    owners: "Owners",
  };
}

export function generateStaticParams() {
  return LANGS.flatMap((lang) =>
    COUNTRIES.map((country) => ({
      lang,
      country: country.slug,
    }))
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang, country: countrySlug } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const country = getCountry(countrySlug);

  if (!country) {
    return {
      title: "Owner country page not found | Sharmar",
    };
  }

  const { title, description } = countryText(country, lang);
  const canonical = `${SITE_URL}${ownerCountryPath(lang, country.slug)}`;

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        ...languageAlternates(country.slug),
        "x-default": `${SITE_URL}${ownerCountryPath("en", country.slug)}`,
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

export default async function OwnerCountryPage({ params }: Props) {
  const { lang: rawLang, country: countrySlug } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const country = getCountry(countrySlug);

  if (!country) notFound();

  const copy = getCountryCopy(lang);
  const cities = getCountryCities(country.slug);
  const marinas = getCountryMarinas(country.slug);
  const faqItems = getFaqItems(country, lang);
  const pageUrl = absoluteSiteUrl(ownerCountryPath(lang, country.slug));
  const text = countryText(country, lang);
  const countryName = countryNameFor(country.slug, country.title, lang);
  const jsonLd = [
    webPageJsonLd({
      url: pageUrl,
      name: text.title,
      description: text.description,
    }),
    breadcrumbJsonLd([
      { name: text.home, url: absoluteSiteUrl(`/${lang}`) },
      { name: text.owners, url: absoluteSiteUrl(`/${lang}/owners`) },
      { name: countryName, url: pageUrl },
    ]),
    faqJsonLd(faqItems),
  ];
  const addLinks = [
    { href: `/${lang}/add/rent/motor`, label: lang === "ru" ? "Сдать моторную лодку" : lang === "me" ? "Dodajte motorni brod za najam" : "List motor boat for rent" },
    { href: `/${lang}/add/rent/sail`, label: lang === "ru" ? "Сдать парусную лодку" : lang === "me" ? "Dodajte jedrilicu za najam" : "List sail boat for rent" },
    { href: `/${lang}/add/sale/motor`, label: lang === "ru" ? "Продать моторную лодку" : lang === "me" ? "Prodajte motorni brod" : "List motor boat for sale" },
    { href: `/${lang}/add/sale/sail`, label: lang === "ru" ? "Продать парусную лодку" : lang === "me" ? "Prodajte jedrilicu" : "List sail boat for sale" },
  ];
  const benefits = text.benefits;

  return (
    <main className="main">
      {jsonLd.map((data, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
        />
      ))}

      <div className="container owner-country-page">
        <Link className="backlink" href={`/${lang}/owners`}>
          {copy.backToOwners}
        </Link>

        <section className="owner-country-hero">
          <p className="kicker">{text.kicker}</p>
          <h1>{text.h1}</h1>
          <p>{text.intro}</p>
          <div className="owner-country-actions">
            {addLinks.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
            <Link href={`/${lang}/owner-dashboard`}>{copy.ownerDashboard}</Link>
          </div>
        </section>

        <section className="owner-country-section" aria-labelledby="locations-title">
          <div className="owner-country-section-head">
            <h2 id="locations-title">{copy.cityMarinaLinks}</h2>
            <p>{text.locationsText}</p>
          </div>

          <div className="location-grid">
            {cities.map((city) => (
              <Link key={city.slug} className="location-card" href={`/${lang}/city/${city.slug}`}>
                <p className="kicker">{countryName}</p>
                <h3>{cityNameFor(city.slug, city.title, lang)}</h3>
                <span>{lang === "ru" ? "Открыть город" : lang === "me" ? "Otvori grad" : "View city"}</span>
              </Link>
            ))}
            {marinas.map((marina) => (
              <Link key={marina.slug} className="location-card" href={`/${lang}/marina/${marina.slug}`}>
                <p className="kicker">{cityNameFor(marina.city.toLowerCase().replace(/\s+/g, "-"), marina.city, lang)}</p>
                <h3>{marina.title}</h3>
                <p>{getMarinaDescription(marina, lang)}</p>
                <span>{lang === "ru" ? "Открыть марину" : lang === "me" ? "Otvori marinu" : "View marina"}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="owner-country-section" aria-labelledby="benefits-title">
          <div className="owner-country-section-head">
            <h2 id="benefits-title">{copy.ownerBenefits}</h2>
            <p>{text.benefitsText}</p>
          </div>
          <div className="benefit-grid">
            {benefits.map((benefit) => (
              <article key={benefit} className="benefit-card">
                <p>{benefit}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="owner-country-section add-band" aria-labelledby="add-title">
          <div>
            <p className="kicker">{copy.addBoat}</p>
            <h2 id="add-title">{copy.startListing}</h2>
            <p>{text.addText}</p>
          </div>
          <Link href={`/${lang}/list-your-boat`}>{text.addLink}</Link>
        </section>

        <section className="owner-country-section" aria-labelledby="faq-title">
          <div className="owner-country-section-head">
            <h2 id="faq-title">{copy.faqTitle}</h2>
            <p>{text.faqText}</p>
          </div>
          <div className="faq-grid">
            {faqItems.map((item) => (
              <article key={item.question} className="benefit-card">
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
              </article>
            ))}
          </div>
        </section>
      </div>

      <style>{`
        .owner-country-page {
          padding-bottom: 64px;
        }

        .owner-country-hero,
        .add-band {
          margin-top: 22px;
          max-width: 980px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 24px;
          padding: 28px;
          background: linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.035));
          box-shadow: 0 24px 70px rgba(0,0,0,0.22);
        }

        .owner-country-hero h1 {
          margin: 8px 0 0;
          font-size: clamp(34px, 7vw, 64px);
          line-height: 0.98;
          letter-spacing: -0.05em;
        }

        .owner-country-hero p,
        .add-band p {
          max-width: 760px;
          color: rgba(255, 255, 255, 0.74);
          font-size: 18px;
          line-height: 1.55;
        }

        .owner-country-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 22px;
        }

        .owner-country-actions a,
        .add-band a,
        .location-card span {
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

        .owner-country-section {
          margin-top: 28px;
          max-width: 1100px;
        }

        .owner-country-section-head {
          margin-bottom: 14px;
        }

        .owner-country-section-head h2,
        .add-band h2 {
          margin: 0;
          line-height: 1.15;
        }

        .owner-country-section-head p {
          max-width: 760px;
          margin: 10px 0 0;
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        .location-grid,
        .benefit-grid,
        .faq-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .location-card,
        .benefit-card {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 18px;
          padding: 18px;
          background: rgba(255,255,255,0.045);
          color: inherit;
          text-decoration: none;
        }

        .location-card {
          display: flex;
          min-height: 235px;
          flex-direction: column;
          justify-content: space-between;
        }

        .location-card h3,
        .benefit-card h3 {
          margin: 6px 0 0;
          line-height: 1.2;
        }

        .location-card p:not(.kicker),
        .benefit-card p:not(.kicker) {
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        @media (max-width: 900px) {
          .location-grid,
          .benefit-grid,
          .faq-grid {
            grid-template-columns: 1fr 1fr;
          }
        }

        @media (max-width: 640px) {
          .owner-country-hero,
          .add-band {
            padding: 20px;
            border-radius: 18px;
          }

          .location-grid,
          .benefit-grid,
          .faq-grid {
            grid-template-columns: 1fr;
          }

          .location-card {
            min-height: auto;
          }
        }
      `}</style>
    </main>
  );
}
