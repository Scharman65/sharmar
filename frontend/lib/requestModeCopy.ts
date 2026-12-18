import type { Lang } from "@/i18n";

// ADR-0003: in request mode nothing is paid when the form is sent; the payment link comes after the
// owner approves. The boat page passes the mode it showed; the server still decides the real mode,
// and without a known mode the page uses the request wording, which never promises an instant payment.
export function bookingModeFromParam(value: string | null): "instant" | "request" {
  return value === "instant" ? "instant" : "request";
}

export function requestModeCopy(lang: Lang) {
  if (lang === "ru") {
    return {
      payOnlineNow: "Оплатить онлайн после одобрения",
      priceEstimateText: "Расчёт обновляется по выбранному маршруту. Онлайн оплачивается только комиссия за бронирование — после одобрения владельцем.",
      secureAuthorization: "Сначала решение владельца",
      secureAuthorizationText: "Сейчас ничего не списывается. Владелец ответит в установленный срок; после одобрения вы получите по email ссылку на оплату комиссии Sharmar.",
      preparing: "Отправляем заявку...",
      continueAuthorization: "Отправить заявку владельцу",
      splitPaymentText: "Онлайн оплачивается только комиссия Sharmar — после одобрения владельцем. Стоимость поездки оплачивается непосредственно владельцу во время поездки.",
    };
  }
  if (lang === "me") {
    return {
      payOnlineNow: "Platite online nakon odobrenja",
      priceEstimateText: "Procjena se ažurira prema odabranoj ruti. Online se plaća samo naknada za rezervaciju — nakon odobrenja vlasnika.",
      secureAuthorization: "Prvo odluka vlasnika",
      secureAuthorizationText: "Sada se ništa ne naplaćuje. Vlasnik odgovara u zadatom roku; nakon odobrenja dobijate email sa linkom za plaćanje Sharmar naknade.",
      preparing: "Šaljemo zahtjev...",
      continueAuthorization: "Pošalji zahtjev vlasniku",
      splitPaymentText: "Online se plaća samo Sharmar naknada — nakon odobrenja vlasnika. Cijena vožnje plaća se direktno vlasniku tokom vožnje.",
    };
  }
  return {
    payOnlineNow: "Pay online after approval",
    priceEstimateText: "The estimate updates from the selected route. Only the booking fee is paid online — after the owner approves.",
    secureAuthorization: "Owner decides first",
    secureAuthorizationText: "Nothing is charged now. The owner replies within the set time; once approved, you get an email with a link to pay the Sharmar fee.",
    preparing: "Sending request...",
    continueAuthorization: "Send request to owner",
    splitPaymentText: "Only the Sharmar booking fee is paid online — after the owner approves. The trip price is paid directly to the owner during the trip.",
  };
}

// Payment lines of the "request received" email in request mode: nothing is paid until approval.
export function requestModePaymentLines(lang: Lang): { payOnlineNow: string; mainExplanation: string } {
  const copy = requestModeCopy(lang);
  return { payOnlineNow: copy.payOnlineNow, mainExplanation: copy.splitPaymentText };
}

// "2027-10-15" -> "15 октября 2027 г." for display; anything else is returned unchanged.
export function formatRequestDate(value: string, lang: Lang): string {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!m) return value;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== value) return value;
  const locale = lang === "ru" ? "ru-RU" : lang === "me" ? "sr-Latn-ME" : "en-GB";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}
