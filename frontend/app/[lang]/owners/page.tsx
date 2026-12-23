import Link from "next/link";
import type { Metadata } from "next";
import { COUNTRIES } from "@/data/geography";
import { isLang, LANGS, type Lang } from "@/i18n";
import { absoluteSiteUrl, breadcrumbJsonLd, faqJsonLd, webPageJsonLd, SITE_URL } from "@/lib/seo-jsonld";
import { countryNameFor } from "@/lib/geoNames";



type FaqCopy = {
  question: string;
  answer: string;
};

type PageCopy = {
  pageTitle: string;
  pageDescription: string;
  backToBoats: string;
  ownerKicker: string;
  ownerDashboard: string;
  whyTitle: string;
  whyText: string;
  whyItems: string[];
  howTitle: string;
  howText: string;
  stepLabel: string;
  steps: string[];
  benefitsTitle: string;
  benefitsText: string;
  benefits: string[];
  onboardingTitle: string;
  onboardingHeading: string;
  onboardingText: string;
  onboardingLink: string;
  countriesTitle: string;
  countriesText: string;
  countryKicker: string;
  listIn: (country: string) => string;
  faqTitle: string;
  faqText: string;
  faq: FaqCopy[];
  home: string;
  owners: string;
};

const COPY: Record<Lang, PageCopy> = {
  en: {
    pageTitle: "List your boat on Sharmar",
    pageDescription: "Sharmar helps boat owners in Montenegro receive clear booking requests and show their boats on marina and destination pages.",
    backToBoats: "Back to boats",
    ownerKicker: "For boat owners",
    ownerDashboard: "Open owner dashboard",
    whyTitle: "Why list with Sharmar",
    whyText: "Sharmar is built around finding a boat by marina and destination, with clear requests for owners.",
    whyItems: [
      "Present your boat with photos, details, marina and routes.",
      "Your boat appears on city and marina pages in three languages: English, Russian and Montenegrin.",
      "Guest requests arrive by email and as phone notifications, with a clear deadline to answer.",
    ],
    howTitle: "How it works",
    howText: "Register, add your boat and routes, and send it for review. After approval the boat is published.",
    stepLabel: "Step",
    steps: ["Register and confirm your email", "Add the boat, photos and routes", "Review by Sharmar and publication"],
    benefitsTitle: "Owner benefits",
    benefitsText: "Practical tools, without promises of earnings, bookings or traffic.",
    benefits: [
      "Guest requests with date, route and number of guests",
      "Guest contacts are shared after the booking fee is paid",
      "Your own calendar: close dates booked elsewhere",
      "Owner dashboard for boats, requests and documents",
    ],
    onboardingTitle: "Simple onboarding",
    onboardingHeading: "Start with the boat you want to list",
    onboardingText: "Choose the form that matches your boat and goal. You can return to the owner dashboard at any time.",
    onboardingLink: "How to start",
    countriesTitle: "Where Sharmar works",
    countriesText: "Sharmar currently works in Montenegro.",
    countryKicker: "Owner page",
    listIn: (country) => `List in ${country}`,
    faqTitle: "FAQ",
    faqText: "What to expect before you start.",
    faq: [
      {
        question: "What does Sharmar help boat owners do?",
        answer: "Sharmar helps owners publish their boat and routes, appear on marina and destination pages, and receive clear booking requests.",
      },
      {
        question: "Does Sharmar promise bookings or earnings?",
        answer: "No. Sharmar provides the listing, visibility and requests, but does not promise earnings, bookings, traffic or occupancy.",
      },
      {
        question: "Can I list boats for rent and for sale?",
        answer: "Yes. You can add a motor boat or a sailing boat for rent or for sale.",
      },
    ],
    home: "Home",
    owners: "Owners",
  },
  ru: {
    pageTitle: "Добавьте лодку на Sharmar",
    pageDescription: "Sharmar помогает владельцам лодок в Черногории получать понятные заявки и показывать лодки на страницах марин и направлений.",
    backToBoats: "Назад к лодкам",
    ownerKicker: "Для владельцев лодок",
    ownerDashboard: "Открыть кабинет владельца",
    whyTitle: "Почему размещать на Sharmar",
    whyText: "Sharmar помогает гостям находить лодку по марине и направлению, а владельцам — получать понятные заявки.",
    whyItems: [
      "Покажите лодку с фото, характеристиками, мариной и маршрутами.",
      "Лодка появляется на страницах городов и марин на трёх языках: русском, английском и черногорском.",
      "Заявки гостей приходят на почту и уведомлением на телефон, с понятным сроком ответа.",
    ],
    howTitle: "Как это работает",
    howText: "Зарегистрируйтесь, добавьте лодку и маршруты и отправьте на проверку. После одобрения лодка публикуется.",
    stepLabel: "Шаг",
    steps: ["Регистрация и подтверждение email", "Лодка, фото и маршруты", "Проверка Sharmar и публикация"],
    benefitsTitle: "Что получает владелец",
    benefitsText: "Практичные инструменты, без обещаний дохода, броней или трафика.",
    benefits: [
      "Заявки гостей с датой, маршрутом и числом гостей",
      "Контакты гостя открываются после оплаты сбора",
      "Свой календарь: можно закрыть даты, занятые на других площадках",
      "Кабинет владельца: лодки, заявки и документы",
    ],
    onboardingTitle: "Простое подключение",
    onboardingHeading: "Начните с лодки, которую хотите разместить",
    onboardingText: "Выберите форму под вашу лодку и цель. В кабинет владельца можно вернуться в любой момент.",
    onboardingLink: "Как начать",
    countriesTitle: "Где работает Sharmar",
    countriesText: "Сейчас Sharmar работает в Черногории.",
    countryKicker: "Страница для владельцев",
    listIn: (country) => `Разместить лодку: ${country}`,
    faqTitle: "Вопросы и ответы",
    faqText: "Что важно знать перед началом.",
    faq: [
      {
        question: "Чем Sharmar помогает владельцам лодок?",
        answer: "Sharmar помогает опубликовать лодку и маршруты, показать их на страницах марин и направлений и получать понятные заявки на бронирование.",
      },
      {
        question: "Обещает ли Sharmar брони или доход?",
        answer: "Нет. Sharmar даёт объявление, видимость и заявки, но не обещает доход, брони, трафик или загрузку.",
      },
      {
        question: "Можно ли сдавать и продавать лодки?",
        answer: "Да. Можно добавить моторную или парусную лодку для аренды или для продажи.",
      },
    ],
    home: "Главная",
    owners: "Владельцам",
  },
  me: {
    pageTitle: "Dodajte plovilo na Sharmar",
    pageDescription: "Sharmar pomaže vlasnicima plovila u Crnoj Gori da dobijaju jasne zahtjeve i prikažu plovila na stranicama marina i destinacija.",
    backToBoats: "Nazad na plovila",
    ownerKicker: "Za vlasnike plovila",
    ownerDashboard: "Otvorite panel vlasnika",
    whyTitle: "Zašto objaviti na Sharmar",
    whyText: "Sharmar pomaže gostima da pronađu plovilo po marini i destinaciji, a vlasnicima da dobijaju jasne zahtjeve.",
    whyItems: [
      "Predstavite plovilo fotografijama, podacima, marinom i rutama.",
      "Plovilo se prikazuje na stranicama gradova i marina na tri jezika: crnogorskom, engleskom i ruskom.",
      "Zahtjevi gostiju stižu na email i kao obavještenje na telefon, sa jasnim rokom za odgovor.",
    ],
    howTitle: "Kako funkcioniše",
    howText: "Registrujte se, dodajte plovilo i rute i pošaljite na provjeru. Nakon odobrenja plovilo se objavljuje.",
    stepLabel: "Korak",
    steps: ["Registracija i potvrda emaila", "Plovilo, fotografije i rute", "Provjera Sharmar i objava"],
    benefitsTitle: "Šta vlasnik dobija",
    benefitsText: "Praktični alati, bez obećanja zarade, rezervacija ili posjeta.",
    benefits: [
      "Zahtjevi gostiju sa datumom, rutom i brojem gostiju",
      "Kontakti gosta se otvaraju nakon plaćanja naknade",
      "Sopstveni kalendar: zatvorite termine zauzete na drugim platformama",
      "Panel vlasnika: plovila, zahtjevi i dokumenti",
    ],
    onboardingTitle: "Jednostavno uključivanje",
    onboardingHeading: "Počnite sa plovilom koje želite da objavite",
    onboardingText: "Izaberite formu za vaše plovilo i cilj. U panel vlasnika se možete vratiti u svakom trenutku.",
    onboardingLink: "Kako početi",
    countriesTitle: "Gdje Sharmar radi",
    countriesText: "Sharmar trenutno radi u Crnoj Gori.",
    countryKicker: "Stranica za vlasnike",
    listIn: (country) => `Objavite plovilo: ${country}`,
    faqTitle: "Česta pitanja",
    faqText: "Šta je važno znati prije početka.",
    faq: [
      {
        question: "Kako Sharmar pomaže vlasnicima plovila?",
        answer: "Sharmar pomaže da objavite plovilo i rute, prikažete ih na stranicama marina i destinacija i dobijate jasne zahtjeve za rezervaciju.",
      },
      {
        question: "Da li Sharmar obećava rezervacije ili zaradu?",
        answer: "Ne. Sharmar daje oglas, vidljivost i zahtjeve, ali ne obećava zaradu, rezervacije, posjete ili popunjenost.",
      },
      {
        question: "Mogu li plovila izdavati i prodavati?",
        answer: "Da. Možete dodati motorno plovilo ili jedrilicu za najam ili za prodaju.",
      },
    ],
    home: "Početna",
    owners: "Vlasnici",
  },
};

function getCopy(lang: Lang): PageCopy {
  return COPY[lang] ?? COPY.en;
}


type Props = {
  params: Promise<{
    lang: string;
  }>;
};



function ownersPath(lang: Lang): string {
  return `/${lang}/owners`;
}

function languageAlternates() {
  return Object.fromEntries(LANGS.map((lang) => [lang, `${SITE_URL}${ownersPath(lang)}`]));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: rawLang } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const copy = getCopy(lang);
  const canonical = `${SITE_URL}${ownersPath(lang)}`;

  return {
    title: `${copy.pageTitle} | Sharmar`,
    description: copy.pageDescription,
    alternates: {
      canonical,
      languages: {
        ...languageAlternates(),
        "x-default": `${SITE_URL}${ownersPath("en")}`,
      },
    },
    openGraph: {
      title: `${copy.pageTitle} | Sharmar`,
      description: copy.pageDescription,
      url: canonical,
      siteName: "Sharmar",
      type: "website",
    },
  };
}

export default async function OwnersPage({ params }: Props) {
  const { lang: rawLang } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const copy = getCopy(lang);
  const pageUrl = absoluteSiteUrl(ownersPath(lang));
  const addLinks = [
    { href: `/${lang}/add/rent/motor`, label: lang === "ru" ? "Сдать моторную лодку" : lang === "me" ? "Dodajte motorni brod za najam" : "List motor boat for rent" },
    { href: `/${lang}/add/rent/sail`, label: lang === "ru" ? "Сдать парусную лодку" : lang === "me" ? "Dodajte jedrilicu za najam" : "List sail boat for rent" },
    { href: `/${lang}/add/sale/motor`, label: lang === "ru" ? "Продать моторную лодку" : lang === "me" ? "Prodajte motorni brod" : "List motor boat for sale" },
    { href: `/${lang}/add/sale/sail`, label: lang === "ru" ? "Продать парусную лодку" : lang === "me" ? "Prodajte jedrilicu" : "List sail boat for sale" },
  ];
  const benefits = copy.benefits;
  const faqItems = copy.faq;
  const jsonLd = [
    webPageJsonLd({
      url: pageUrl,
      name: `${copy.pageTitle} | Sharmar`,
      description: copy.pageDescription,
    }),
    breadcrumbJsonLd([
      { name: copy.home, url: absoluteSiteUrl(`/${lang}`) },
      { name: copy.owners, url: pageUrl },
    ]),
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

      <div className="container owner-page">
        <Link className="backlink" href={`/${lang}/boats`}>
          {copy.backToBoats}
        </Link>

        <section className="owner-hero">
          <p className="kicker">{copy.ownerKicker}</p>
          <h1>{copy.pageTitle}</h1>
          <p>{copy.pageDescription}</p>
          <div className="owner-actions">
            {addLinks.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
            <Link href={`/${lang}/owner-dashboard`}>{copy.ownerDashboard}</Link>
          </div>
        </section>

        <section className="owner-section" aria-labelledby="why-list-title">
          <div className="owner-section-head">
            <h2 id="why-list-title">{copy.whyTitle}</h2>
            <p>{copy.whyText}</p>
          </div>
          <div className="owner-grid">
            {copy.whyItems.map((text) => (
              <article key={text} className="owner-card">
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="owner-section" aria-labelledby="how-title">
          <div className="owner-section-head">
            <h2 id="how-title">{copy.howTitle}</h2>
            <p>{copy.howText}</p>
          </div>
          <div className="owner-grid">
            {copy.steps.map((step, index) => (
              <article key={step} className="owner-card">
                <p className="kicker">{copy.stepLabel} {index + 1}</p>
                <h3>{step}</h3>
              </article>
            ))}
          </div>
        </section>

        <section className="owner-section" aria-labelledby="benefits-title">
          <div className="owner-section-head">
            <h2 id="benefits-title">{copy.benefitsTitle}</h2>
            <p>{copy.benefitsText}</p>
          </div>
          <div className="owner-grid">
            {benefits.map((benefit) => (
              <article key={benefit} className="owner-card">
                <p>{benefit}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="owner-section owner-band" aria-labelledby="onboarding-title">
          <div>
            <p className="kicker">{copy.onboardingTitle}</p>
            <h2 id="onboarding-title">{copy.onboardingHeading}</h2>
            <p>{copy.onboardingText}</p>
          </div>
          <Link href={`/${lang}/list-your-boat`}>{copy.onboardingLink}</Link>
        </section>

        <section className="owner-section" aria-labelledby="countries-title">
          <div className="owner-section-head">
            <h2 id="countries-title">{copy.countriesTitle}</h2>
            <p>{copy.countriesText}</p>
          </div>
          <div className="owner-grid">
            {COUNTRIES.map((country) => (
              <Link key={country.slug} className="owner-card owner-link-card" href={`/${lang}/owners/${country.slug}`}>
                <p className="kicker">{copy.countryKicker}</p>
                <h3>{countryNameFor(country.slug, country.title, lang)}</h3>
                <span>{copy.listIn(countryNameFor(country.slug, country.title, lang))}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="owner-section" aria-labelledby="faq-title">
          <div className="owner-section-head">
            <h2 id="faq-title">{copy.faqTitle}</h2>
            <p>{copy.faqText}</p>
          </div>
          <div className="owner-faq-grid">
            {faqItems.map((item) => (
              <article key={item.question} className="owner-card">
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
              </article>
            ))}
          </div>
        </section>
      </div>

      <style>{`
        .owner-page {
          padding-bottom: 64px;
        }

        .owner-hero,
        .owner-band {
          margin-top: 22px;
          max-width: 980px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 24px;
          padding: 28px;
          background: linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.035));
          box-shadow: 0 24px 70px rgba(0,0,0,0.22);
        }

        .owner-hero h1 {
          margin: 8px 0 0;
          font-size: clamp(34px, 7vw, 64px);
          line-height: 0.98;
          letter-spacing: -0.05em;
        }

        .owner-hero p,
        .owner-band p {
          max-width: 760px;
          color: rgba(255, 255, 255, 0.74);
          font-size: 18px;
          line-height: 1.55;
        }

        .owner-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 22px;
        }

        .owner-actions a,
        .owner-band a,
        .owner-link-card span {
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

        .owner-section {
          margin-top: 28px;
          max-width: 1100px;
        }

        .owner-section-head {
          margin-bottom: 14px;
        }

        .owner-section-head h2,
        .owner-band h2 {
          margin: 0;
          line-height: 1.15;
        }

        .owner-section-head p {
          max-width: 760px;
          margin: 10px 0 0;
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        .owner-grid,
        .owner-faq-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .owner-card {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 18px;
          padding: 18px;
          background: rgba(255,255,255,0.045);
          color: inherit;
          text-decoration: none;
        }

        .owner-link-card {
          min-height: 170px;
        }

        .owner-card h3 {
          margin: 6px 0 0;
          line-height: 1.2;
        }

        .owner-card p:not(.kicker) {
          color: rgba(255, 255, 255, 0.72);
          line-height: 1.55;
        }

        .owner-band {
          display: flex;
          align-items: end;
          justify-content: space-between;
          gap: 20px;
        }

        @media (max-width: 900px) {
          .owner-grid,
          .owner-faq-grid {
            grid-template-columns: 1fr 1fr;
          }

          .owner-band {
            display: grid;
          }
        }

        @media (max-width: 640px) {
          .owner-hero,
          .owner-band {
            padding: 20px;
            border-radius: 18px;
          }

          .owner-grid,
          .owner-faq-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </main>
  );
}
