import Link from "next/link";
import { isLang, type Lang } from "@/i18n";

type Props = {
  params: Promise<{ lang: string }>;
};

const copy = {
  en: {
    title: "Terms of service",
    intro:
      "These terms describe the general rules and responsibilities related to using the Sharmar marketplace platform.",
    sections: [
      {
        title: "Platform role",
        text:
          "Sharmar operates as a yacht discovery and booking request platform connecting guests with yacht owners and operators.",
      },
      {
        title: "Booking requests",
        text:
          "Submitting a booking request does not guarantee availability. A booking is confirmed only after the Sharmar booking fee is paid; for boats that need the owner's approval, the owner approves the request first. Cancellations and refunds follow the Cancellation and refund policy.",
      },
      {
        title: "Owner responsibility",
        text:
          "Yacht owners and operators are responsible for the accuracy of listings, availability, pricing, licenses, safety compliance, and the delivery of charter services.",
      },
      {
        title: "Guest responsibility",
        text:
          "Guests are responsible for providing accurate booking information, complying with local maritime rules, and following instructions provided by yacht owners or operators.",
      },
      {
        title: "Availability and pricing",
        text:
          "Availability, prices, routes and schedules shown on the site may change with the season, weather, technical condition and owner decisions. Once you book, the trip price, the fee and the amount payable to the owner are fixed in your booking and do not change.",
      },
      {
        title: "Payments",
        text:
          "Only the Sharmar booking fee (10% of the trip price) is paid on the website. The payment is processed by Dodo Payments, the merchant of record shown on your receipt. The rest of the trip price is paid to the owner on the day of the trip, and the owner issues the receipt for that amount.",
      },
      {
        title: "Limitation of liability",
        text:
          "Sharmar provides the marketplace platform but does not directly operate yachts or provide maritime transportation services.",
      },
    ],
    note:
      "By using Sharmar, users agree to use the platform lawfully and responsibly.",
    back: "Back to homepage",
  },
  ru: {
    title: "Условия использования",
    intro:
      "Эти условия описывают основные правила и ответственность при использовании платформы Sharmar.",
    sections: [
      {
        title: "Роль платформы",
        text:
          "Sharmar является платформой для поиска яхт и отправки заявок на бронирование, соединяющей гостей с владельцами яхт и операторами.",
      },
      {
        title: "Заявки на бронирование",
        text:
          "Отправка заявки не гарантирует доступность. Бронь подтверждена только после оплаты комиссии Sharmar за бронирование; для лодок, где нужно одобрение владельца, владелец сначала одобряет заявку. Отмена и возврат — по Политике отмены и возврата.",
      },
      {
        title: "Ответственность владельца",
        text:
          "Владельцы яхт и операторы несут ответственность за точность объявлений, доступность, цены, лицензии, соблюдение требований безопасности и предоставление услуг.",
      },
      {
        title: "Ответственность гостя",
        text:
          "Гости обязаны предоставлять корректную информацию, соблюдать местные морские правила и следовать инструкциям владельцев или операторов.",
      },
      {
        title: "Доступность и цены",
        text:
          "Доступность, цены, маршруты и расписания на сайте могут меняться в зависимости от сезона, погоды, технического состояния и решений владельца. После бронирования стоимость поездки, комиссия и сумма для владельца фиксируются в брони и не меняются.",
      },
      {
        title: "Оплаты",
        text:
          "Через сайт оплачивается только комиссия Sharmar за бронирование (10% от стоимости поездки). Платёж принимает Dodo Payments — продавец (merchant of record), он указан в чеке. Остальная стоимость поездки оплачивается владельцу в день поездки; чек на эту сумму выдаёт владелец.",
      },
      {
        title: "Ограничение ответственности",
        text:
          "Sharmar предоставляет платформу marketplace, но не управляет яхтами напрямую и не оказывает морские транспортные услуги.",
      },
    ],
    note:
      "Используя Sharmar, пользователь соглашается использовать платформу законно и добросовестно.",
    back: "На главную",
  },
  me: {
    title: "Uslovi korišćenja",
    intro:
      "Ovi uslovi opisuju osnovna pravila i odgovornosti vezane za korišćenje Sharmar marketplace platforme.",
    sections: [
      {
        title: "Uloga platforme",
        text:
          "Sharmar funkcioniše kao platforma za pronalaženje jahti i slanje zahtjeva za rezervaciju koja povezuje goste sa vlasnicima jahti i operaterima.",
      },
      {
        title: "Zahtjevi za rezervaciju",
        text:
          "Slanje zahtjeva ne garantuje dostupnost. Rezervacija je potvrđena tek nakon plaćanja Sharmar naknade za rezervaciju; za plovila gdje je potrebno odobrenje vlasnika, vlasnik prvo odobrava zahtjev. Otkazivanje i povraćaj novca — prema Politici otkazivanja i povraćaja novca.",
      },
      {
        title: "Odgovornost vlasnika",
        text:
          "Vlasnici jahti i operateri odgovorni su za tačnost oglasa, dostupnost, cijene, licence, bezbjednost i pružanje usluga.",
      },
      {
        title: "Odgovornost gosta",
        text:
          "Gosti su odgovorni za davanje tačnih informacija, poštovanje lokalnih pomorskih pravila i instrukcija vlasnika ili operatera.",
      },
      {
        title: "Dostupnost i cijene",
        text:
          "Dostupnost, cijene, rute i rasporedi na sajtu mogu se mijenjati zavisno od sezone, vremena, tehničkog stanja i odluka vlasnika. Nakon rezervacije cijena vožnje, naknada i iznos za vlasnika utvrđeni su u rezervaciji i ne mijenjaju se.",
      },
      {
        title: "Plaćanja",
        text:
          "Preko sajta se plaća samo Sharmar naknada za rezervaciju (10% cijene vožnje). Plaćanje obrađuje Dodo Payments — prodavac (merchant of record), naveden na računu. Ostatak cijene vožnje plaća se vlasniku na dan vožnje; račun za taj iznos izdaje vlasnik.",
      },
      {
        title: "Ograničenje odgovornosti",
        text:
          "Sharmar pruža marketplace platformu, ali ne upravlja direktno jahtama niti pruža usluge pomorskog prevoza.",
      },
    ],
    note:
      "Korišćenjem Sharmar platforme korisnik pristaje da koristi platformu zakonito i odgovorno.",
    back: "Nazad na početnu",
  },
};

export default async function TermsPage({ params }: Props) {
  const { lang: rawLang } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const ui = copy[lang];

  return (
    <main className="main">
      <div className="container" style={{ maxWidth: 900 }}>
        <p className="kicker">Sharmar Marketplace</p>

        <h1 className="h1">{ui.title}</h1>

        <p style={{ lineHeight: 1.75, color: "rgba(255,255,255,0.78)" }}>
          {ui.intro}
        </p>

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
              <h2 style={{ margin: 0, fontSize: 22 }}>
                {section.title}
              </h2>

              <p
                style={{
                  marginBottom: 0,
                  lineHeight: 1.7,
                  color: "rgba(255,255,255,0.74)",
                }}
              >
                {section.text}
              </p>
            </section>
          ))}
        </div>

        <p
          style={{
            marginTop: 28,
            lineHeight: 1.7,
            color: "rgba(255,255,255,0.68)",
          }}
        >
          {ui.note}
        </p>

        <Link
          className="button secondary"
          href={`/${lang}`}
          style={{ marginTop: 20 }}
        >
          {ui.back}
        </Link>
      </div>
    </main>
  );
}
