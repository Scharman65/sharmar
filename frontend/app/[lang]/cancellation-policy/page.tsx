import Link from "next/link";
import { isLang, type Lang } from "@/i18n";

type Props = {
  params: Promise<{ lang: string }>;
};

// Rules: ADR-0003 §8 "variant B" (approved 17.12.2026) and refund decision D4 (20.12.2026).
// Keep this text in line with openspec/specs/refunds; a lawyer review is still open (ADR-0003 §13.3).
const copy = {
  en: {
    title: "Cancellation and refund policy",
    intro:
      "On Sharmar you pay online only the Sharmar booking fee (10% of the trip price). The rest of the trip price is paid directly to the boat owner on the day of the trip. This page explains what happens to the fee if a trip does not take place.",
    sections: [
      {
        title: "When a booking is confirmed",
        text:
          "A booking is confirmed only after the Sharmar fee is paid. The trip price, the fee and the amount payable to the owner are fixed in your request at the moment you book and do not change later.",
      },
      {
        title: "Requests the owner has to approve",
        text:
          "For such boats the owner first approves your request, then you pay the fee before the deadline shown in the e-mail. If the owner declines, does not answer in time, or the fee is not paid in time, the request closes and nothing is charged.",
      },
      {
        title: "If you cancel",
        text:
          "You can cancel a confirmed trip through Sharmar support, and in the last day before departure also with the link in the reminder e-mail. The Sharmar fee is not refunded when you cancel yourself: it pays for the booking that the owner kept for you. You owe the owner nothing for a cancelled trip.",
      },
      {
        title: "If the owner cancels or does not show up",
        text:
          "You get the full Sharmar fee back. Sharmar may offer you a similar boat on the same date; you decide whether to take it. If the owner does not show up, tell Sharmar support within 24 hours after the planned end of the trip.",
      },
      {
        title: "Weather",
        text:
          "The reason must be an official storm warning for the area of departure; the opinion of either side is not enough. You can move the trip free of charge to another free date of the same boat within 12 months, and your fee moves with it. If no suitable date can be found, the fee is refunded.",
      },
      {
        title: "Errors on our side",
        text:
          "If the same time was booked twice or a payment could not be matched to your booking, Sharmar refunds the fee in full.",
      },
      {
        title: "How refunds are paid",
        text:
          "Within 30 days after payment the fee is returned to the card you paid with, through our payment provider Dodo Payments. Later, or if a card refund is not possible, the company ORNOVA WELLNESS DOO returns it by bank transfer within 10 working days; we ask for your bank details only through a secure form on the website, never by e-mail or messenger. When the money reaches your account depends on your bank.",
      },
    ],
    note:
      "Online payments are processed by Dodo Payments, which acts as the merchant of record and is shown on your receipt. Sharmar connects guests with independent boat owners and does not operate the boats itself. Questions: the Support page.",
    back: "Back to homepage",
  },
  ru: {
    title: "Политика отмены и возврата",
    intro:
      "На Sharmar онлайн оплачивается только комиссия Sharmar за бронирование — 10% от стоимости поездки. Остальную сумму вы платите владельцу лодки в день поездки. Здесь объясняется, что происходит с комиссией, если поездка не состоялась.",
    sections: [
      {
        title: "Когда бронь подтверждена",
        text:
          "Бронь подтверждена только после оплаты комиссии Sharmar. Стоимость поездки, комиссия и сумма для владельца фиксируются в заявке в момент бронирования и потом не меняются.",
      },
      {
        title: "Заявки, которые одобряет владелец",
        text:
          "Для таких лодок владелец сначала одобряет заявку, затем вы оплачиваете комиссию до срока, указанного в письме. Если владелец отказал, не ответил вовремя или комиссия не оплачена в срок, заявка закрывается и деньги не списываются.",
      },
      {
        title: "Если отменяете вы",
        text:
          "Подтверждённую поездку можно отменить через поддержку Sharmar, а в последние сутки до выхода — и по ссылке из письма-напоминания. Если вы отменяете поездку сами, комиссия Sharmar не возвращается: она оплачивает бронь, которую владелец держал для вас. Владельцу за отменённую поездку вы ничего не должны.",
      },
      {
        title: "Если отменил владелец или он не пришёл",
        text:
          "Комиссия Sharmar возвращается полностью. Sharmar может предложить похожую лодку на ту же дату — соглашаться или нет, решаете вы. Если владелец не пришёл, сообщите в поддержку Sharmar в течение 24 часов после планового окончания поездки.",
      },
      {
        title: "Погода",
        text:
          "Основание — только официальное штормовое предупреждение для района выхода; мнения сторон недостаточно. Поездку можно бесплатно перенести на другую свободную дату той же лодки в пределах 12 месяцев, комиссия переходит на новую дату. Если подходящей даты нет, комиссия возвращается.",
      },
      {
        title: "Ошибка с нашей стороны",
        text:
          "Если одно и то же время оказалось забронировано дважды или оплату не удалось связать с вашей бронью, Sharmar возвращает комиссию полностью.",
      },
      {
        title: "Как возвращаются деньги",
        text:
          "В течение 30 дней после оплаты комиссия возвращается на карту, с которой вы платили, через нашего платёжного провайдера Dodo Payments. Позже или если возврат на карту невозможен, её возвращает банковским переводом компания ORNOVA WELLNESS DOO в течение 10 рабочих дней; реквизиты мы запрашиваем только через защищённую форму на сайте, никогда — по почте или в мессенджере. Когда деньги поступят на счёт, зависит от вашего банка.",
      },
    ],
    note:
      "Онлайн-платежи принимает Dodo Payments — он выступает продавцом (merchant of record) и указан в вашем чеке. Sharmar соединяет гостей с независимыми владельцами лодок и сам лодками не управляет. Вопросы — на странице «Поддержка».",
    back: "На главную",
  },
  me: {
    title: "Politika otkazivanja i povraćaja novca",
    intro:
      "Na Sharmar platformi online plaćate samo Sharmar naknadu za rezervaciju — 10% cijene vožnje. Ostatak cijene plaćate vlasniku plovila na dan vožnje. Ovdje je objašnjeno šta se dešava sa naknadom ako se vožnja ne održi.",
    sections: [
      {
        title: "Kada je rezervacija potvrđena",
        text:
          "Rezervacija je potvrđena tek nakon plaćanja Sharmar naknade. Cijena vožnje, naknada i iznos za vlasnika utvrđuju se u zahtjevu u trenutku rezervacije i kasnije se ne mijenjaju.",
      },
      {
        title: "Zahtjevi koje vlasnik odobrava",
        text:
          "Za takva plovila vlasnik prvo odobrava zahtjev, a zatim plaćate naknadu do roka navedenog u e-poruci. Ako vlasnik odbije, ne odgovori na vrijeme ili naknada ne bude plaćena u roku, zahtjev se zatvara i ništa se ne naplaćuje.",
      },
      {
        title: "Ako vi otkažete",
        text:
          "Potvrđenu vožnju možete otkazati preko Sharmar podrške, a u posljednja 24 sata prije polaska i putem linka iz e-poruke podsjetnika. Ako sami otkažete, Sharmar naknada se ne vraća: ona plaća rezervaciju koju je vlasnik držao za vas. Vlasniku za otkazanu vožnju ne dugujete ništa.",
      },
      {
        title: "Ako vlasnik otkaže ili ne dođe",
        text:
          "Dobijate cijelu Sharmar naknadu nazad. Sharmar vam može ponuditi slično plovilo za isti datum — vi odlučujete da li ga prihvatate. Ako vlasnik ne dođe, javite se Sharmar podršci u roku od 24 sata nakon planiranog kraja vožnje.",
      },
      {
        title: "Vrijeme",
        text:
          "Osnov je samo zvanično upozorenje na nevrijeme za područje polaska; mišljenje strana nije dovoljno. Vožnju možete besplatno pomjeriti na drugi slobodan termin istog plovila u roku od 12 mjeseci, a naknada prelazi na novi datum. Ako odgovarajući termin ne postoji, naknada se vraća.",
      },
      {
        title: "Greška na našoj strani",
        text:
          "Ako je isto vrijeme rezervisano dva puta ili plaćanje nije moglo biti povezano sa vašom rezervacijom, Sharmar vraća cijelu naknadu.",
      },
      {
        title: "Kako se novac vraća",
        text:
          "U roku od 30 dana od plaćanja naknada se vraća na karticu kojom ste platili, preko našeg platnog provajdera Dodo Payments. Kasnije, ili ako povraćaj na karticu nije moguć, vraća je bankovnim transferom kompanija ORNOVA WELLNESS DOO u roku od 10 radnih dana; podatke o računu tražimo samo preko zaštićene forme na sajtu, nikada e-poštom ili porukom. Kada novac stigne na račun zavisi od vaše banke.",
      },
    ],
    note:
      "Online plaćanja obrađuje Dodo Payments, koji je prodavac (merchant of record) i naveden je na vašem računu. Sharmar povezuje goste sa nezavisnim vlasnicima plovila i sam ne upravlja plovilima. Pitanja: stranica Podrška.",
    back: "Na početnu",
  },
} as const;

export default async function CancellationPolicyPage({ params }: Props) {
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
              <h2 style={{ margin: 0, fontSize: 22 }}>{section.title}</h2>
              <p style={{ marginBottom: 0, lineHeight: 1.7, color: "rgba(255,255,255,0.74)" }}>
                {section.text}
              </p>
            </section>
          ))}
        </div>

        <p style={{ marginTop: 28, lineHeight: 1.7, color: "rgba(255,255,255,0.68)" }}>
          {ui.note}
        </p>

        <Link className="button secondary" href={`/${lang}`} style={{ marginTop: 20 }}>
          {ui.back}
        </Link>
      </div>
    </main>
  );
}
