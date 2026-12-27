import Link from "next/link";
import { isLang, type Lang } from "@/i18n";

type Props = {
  params: Promise<{ lang: string }>;
};

// Describes what the site actually collects (checked against the code on 27.12.2026).
// When a new kind of data or a new service provider is added, update this page in all three languages.
// A lawyer review is still open (ADR-0003 §13.3).
const CONTROLLER = "ORNOVA WELLNESS DOO";
const CONTACT = "support@sharmar.me";

const copy = {
  en: {
    title: "Privacy policy",
    intro: `This page explains which personal data Sharmar collects, why, who receives it and what rights you have. The controller of your data is ${CONTROLLER}, the company that runs Sharmar. Contact for any privacy question: ${CONTACT}.`,
    sections: [
      {
        title: "Guests: what we collect",
        text:
          "When you send a booking request: your name, e-mail, phone number, the number of guests, your language, the boat, route, date and time, and the prices of the booking. If you leave a review after the trip: the rating and the text. Card details are entered on the page of our payment provider Dodo Payments; Sharmar does not see or store card numbers.",
      },
      {
        title: "Boat owners: what we collect",
        text:
          "Name, e-mail, phone and WhatsApp number, company name, country and language; the boats, routes, prices, photos and calendars you add, including links to calendars of other platforms; an identity document for owner verification, kept in closed storage and visible only to Sharmar administrators; and, if you switch them on, browser push notification subscriptions.",
      },
      {
        title: "Why we use it",
        text:
          "To process bookings and payments, to send booking e-mails and reminders, to avoid double bookings, to verify owners, to handle cancellations, refunds and complaints, to protect the site against fraud and abuse, and to keep the accounting records required by law. Push notifications are sent only with your consent, which you can withdraw at any time in the owner dashboard.",
      },
      {
        title: "Who sees your data",
        text:
          "Contacts are shared between guest and owner only after the Sharmar fee is paid: the guest gets the owner's name, phone and e-mail, the owner gets the guest's name, phone and e-mail. In a public review only your first name, the rating, the text and the month of the trip are shown. Sharmar administrators see what they need to run the service.",
      },
      {
        title: "Service providers",
        text:
          "Dodo Payments processes online payments and acts as the merchant of record. Resend sends our e-mails. Vercel hosts the website, Hetzner hosts our servers and database, Cloudflare provides the domain name service and e-mail forwarding. They process data only to provide these services to us. Some of them may process data outside your country; in that case the transfer relies on the safeguards in their data processing terms.",
      },
      {
        title: "Cookies and storage in your browser",
        text:
          "We use only the cookies needed for the site to work: a session cookie for owners and for administrators after login. The booking form keeps your draft in your browser so that it is not lost on reload. We do not use advertising or tracking cookies.",
      },
      {
        title: "How long we keep data",
        text:
          "Booking and payment records are kept as long as accounting and tax law requires. Owner accounts and their data are kept while the account exists; the identity document is kept while it is needed for verification. If the booking fee has to be refunded by bank transfer, we ask for the account holder's name and the IBAN only through a personal secure form; they are stored encrypted, seen only by the Sharmar administrator who makes the transfer, and erased 30 days after the transfer.",
      },
      {
        title: "Your rights",
        text: `You can ask for a copy of your data, its correction or deletion, a restriction of processing or a transfer of your data, and you can object to processing. Write to ${CONTACT}. We answer within one month. You can also complain to the data protection authority of Montenegro (Agencija za zaštitu ličnih podataka i slobodan pristup informacijama) or of the EU country where you live.`,
      },
    ],
    note: "We may update this page when the service changes; the current version is always published here.",
    back: "Back to homepage",
  },
  ru: {
    title: "Политика конфиденциальности",
    intro: `Здесь объясняется, какие персональные данные собирает Sharmar, зачем, кто их получает и какие у вас права. Контролёр ваших данных — ${CONTROLLER}, компания, которая управляет Sharmar. По любым вопросам о данных: ${CONTACT}.`,
    sections: [
      {
        title: "Гости: что мы собираем",
        text:
          "При заявке на бронирование: имя, email, телефон, число гостей, язык, лодку, маршрут, дату и время, цены брони. Если после поездки вы оставляете отзыв: оценку и текст. Данные карты вы вводите на странице нашего платёжного провайдера Dodo Payments; Sharmar номера карт не видит и не хранит.",
      },
      {
        title: "Владельцы лодок: что мы собираем",
        text:
          "Имя, email, телефон и WhatsApp, название компании, страну и язык; лодки, маршруты, цены, фото и календари, которые вы добавляете, включая ссылки на календари других площадок; документ, удостоверяющий личность, для проверки владельца — он хранится в закрытом хранилище и виден только администраторам Sharmar; и, если вы их включили, подписки на push-уведомления в браузере.",
      },
      {
        title: "Зачем мы их используем",
        text:
          "Чтобы оформлять брони и оплаты, отправлять письма и напоминания о бронях, не допускать двойных броней, проверять владельцев, обрабатывать отмены, возвраты и жалобы, защищать сайт от мошенничества и злоупотреблений и вести учёт, который требует закон. Push-уведомления отправляются только с вашего согласия; его можно отозвать в любой момент в кабинете владельца.",
      },
      {
        title: "Кто видит ваши данные",
        text:
          "Контакты гость и владелец получают друг от друга только после оплаты комиссии Sharmar: гость — имя, телефон и email владельца, владелец — имя, телефон и email гостя. В публичном отзыве показываются только ваше имя (без фамилии), оценка, текст и месяц поездки. Администраторы Sharmar видят то, что нужно для работы сервиса.",
      },
      {
        title: "Поставщики услуг",
        text:
          "Dodo Payments принимает онлайн-платежи и выступает продавцом (merchant of record). Resend отправляет наши письма. Vercel размещает сайт, Hetzner — наши серверы и базу данных, Cloudflare обслуживает доменное имя и пересылку почты. Они обрабатывают данные только для оказания нам этих услуг. Часть из них может обрабатывать данные за пределами вашей страны; в этом случае передача опирается на гарантии из их условий обработки данных.",
      },
      {
        title: "Cookie и хранение в браузере",
        text:
          "Мы используем только cookie, без которых сайт не работает: cookie сессии для владельцев и администраторов после входа. Форма бронирования сохраняет черновик в вашем браузере, чтобы он не пропал при перезагрузке страницы. Рекламных и отслеживающих cookie мы не используем.",
      },
      {
        title: "Сколько мы храним данные",
        text:
          "Записи о бронях и оплатах хранятся столько, сколько требует закон о бухгалтерском учёте и налогах. Аккаунт владельца и его данные хранятся, пока аккаунт существует; документ владельца — пока он нужен для проверки. Если сбор за бронирование нужно вернуть банковским переводом, имя владельца счёта и IBAN мы запрашиваем только через личную защищённую форму; они хранятся в зашифрованном виде, их видит только администратор Sharmar, который делает перевод, и удаляются через 30 дней после перевода.",
      },
      {
        title: "Ваши права",
        text: `Вы можете запросить копию своих данных, их исправление или удаление, ограничение обработки или передачу данных, а также возразить против обработки. Пишите на ${CONTACT}. Мы отвечаем в течение месяца. Вы также можете подать жалобу в орган по защите данных Черногории (Agencija za zaštitu ličnih podataka i slobodan pristup informacijama) или страны ЕС, где вы живёте.`,
      },
    ],
    note: "Мы можем обновлять эту страницу, когда меняется сервис; действующая версия всегда опубликована здесь.",
    back: "На главную",
  },
  me: {
    title: "Politika privatnosti",
    intro: `Ova stranica objašnjava koje lične podatke Sharmar prikuplja, zašto, ko ih prima i koja su vaša prava. Rukovalac vašim podacima je ${CONTROLLER}, kompanija koja upravlja platformom Sharmar. Kontakt za sva pitanja o podacima: ${CONTACT}.`,
    sections: [
      {
        title: "Gosti: šta prikupljamo",
        text:
          "Kada pošaljete zahtjev za rezervaciju: ime, e-poštu, broj telefona, broj gostiju, jezik, plovilo, rutu, datum i vrijeme i cijene rezervacije. Ako nakon vožnje ostavite recenziju: ocjenu i tekst. Podatke o kartici unosite na stranici našeg platnog provajdera Dodo Payments; Sharmar ne vidi i ne čuva brojeve kartica.",
      },
      {
        title: "Vlasnici plovila: šta prikupljamo",
        text:
          "Ime, e-poštu, broj telefona i WhatsApp, naziv kompanije, državu i jezik; plovila, rute, cijene, fotografije i kalendare koje dodate, uključujući linkove ka kalendarima drugih platformi; lični dokument za provjeru vlasnika, koji se čuva u zatvorenom skladištu i vidljiv je samo Sharmar administratorima; i, ako ih uključite, pretplate na push obavještenja u pregledaču.",
      },
      {
        title: "Zašto ih koristimo",
        text:
          "Da obradimo rezervacije i plaćanja, šaljemo e-poruke i podsjetnike o rezervacijama, spriječimo dvostruke rezervacije, provjerimo vlasnike, obradimo otkazivanja, povraćaje i žalbe, zaštitimo sajt od prevara i zloupotreba i vodimo evidenciju koju zakon zahtijeva. Push obavještenja šaljemo samo uz vašu saglasnost, koju možete povući u bilo kom trenutku u panelu vlasnika.",
      },
      {
        title: "Ko vidi vaše podatke",
        text:
          "Kontakte gost i vlasnik dobijaju jedan od drugog tek nakon plaćanja Sharmar naknade: gost — ime, telefon i e-poštu vlasnika, vlasnik — ime, telefon i e-poštu gosta. U javnoj recenziji prikazuju se samo vaše ime (bez prezimena), ocjena, tekst i mjesec vožnje. Sharmar administratori vide ono što je potrebno za rad usluge.",
      },
      {
        title: "Pružaoci usluga",
        text:
          "Dodo Payments obrađuje online plaćanja i prodavac je (merchant of record). Resend šalje naše e-poruke. Vercel hostuje sajt, Hetzner naše servere i bazu podataka, a Cloudflare pruža uslugu domena i prosljeđivanja e-pošte. Oni obrađuju podatke samo da bi nam pružili te usluge. Neki od njih mogu obrađivati podatke van vaše zemlje; u tom slučaju prenos se oslanja na zaštitne mjere iz njihovih uslova obrade podataka.",
      },
      {
        title: "Kolačići i čuvanje u pregledaču",
        text:
          "Koristimo samo kolačiće bez kojih sajt ne radi: kolačić sesije za vlasnike i administratore nakon prijave. Forma za rezervaciju čuva nacrt u vašem pregledaču da se ne izgubi pri ponovnom učitavanju. Ne koristimo reklamne kolačiće niti kolačiće za praćenje.",
      },
      {
        title: "Koliko dugo čuvamo podatke",
        text:
          "Evidencija o rezervacijama i plaćanjima čuva se onoliko koliko zahtijevaju zakoni o računovodstvu i porezima. Nalog vlasnika i njegovi podaci čuvaju se dok nalog postoji; dokument vlasnika — dok je potreban za provjeru. Ako se naknada za rezervaciju mora vratiti bankovnim transferom, ime vlasnika računa i IBAN tražimo samo preko lične zaštićene forme; čuvaju se šifrovani, vidi ih samo administrator Sharmar-a koji vrši uplatu i brišu se 30 dana nakon uplate.",
      },
      {
        title: "Vaša prava",
        text: `Možete zatražiti kopiju svojih podataka, njihovu ispravku ili brisanje, ograničenje obrade ili prenos podataka, kao i prigovoriti obradi. Pišite na ${CONTACT}. Odgovaramo u roku od mjesec dana. Možete podnijeti i pritužbu Agenciji za zaštitu ličnih podataka i slobodan pristup informacijama Crne Gore ili nadležnom organu države EU u kojoj živite.`,
      },
    ],
    note: "Ovu stranicu možemo ažurirati kada se usluga promijeni; važeća verzija je uvijek objavljena ovdje.",
    back: "Na početnu",
  },
} as const;

export default async function PrivacyPage({ params }: Props) {
  const { lang: rawLang } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const ui = copy[lang];

  return (
    <main className="main">
      <div className="container" style={{ maxWidth: 900 }}>
        <p className="kicker">Sharmar Marketplace</p>
        <h1 className="h1">{ui.title}</h1>
        <p style={{ lineHeight: 1.75, color: "rgba(255,255,255,0.78)" }}>{ui.intro}</p>

        <div style={{ display: "grid", gap: 16, marginTop: 28 }}>
          {ui.sections.map((section) => (
            <section
              key={section.title}
              style={{
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 18,
                padding: 18,
                background: "rgba(255,255,255,0.045)",
              }}
            >
              <h2 style={{ margin: 0, fontSize: 22 }}>{section.title}</h2>
              <p style={{ marginBottom: 0, lineHeight: 1.7, color: "rgba(255,255,255,0.74)" }}>{section.text}</p>
            </section>
          ))}
        </div>

        <p style={{ marginTop: 28, lineHeight: 1.7, color: "rgba(255,255,255,0.68)" }}>{ui.note}</p>

        <Link className="button secondary" href={`/${lang}`} style={{ marginTop: 20 }}>
          {ui.back}
        </Link>
      </div>
    </main>
  );
}
