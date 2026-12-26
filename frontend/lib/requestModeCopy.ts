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
      secureAuthorization: "1. Сначала решение владельца",
      secureAuthorizationText: "Сейчас ничего не списывается. Владелец ответит в установленный срок.",
      ownerConfirms: "2. Затем оплата комиссии онлайн",
      ownerConfirmsText: "После одобрения придёт email со ссылкой на оплату комиссии Sharmar. Бронь подтверждается после этой оплаты.",
      captureAfterApproval: "3. Поездку вы оплачиваете владельцу",
      captureAfterApprovalText: "Стоимость поездки не списывается онлайн: вы платите её владельцу во время поездки. Контакты владельца придут после оплаты комиссии.",
      preparing: "Отправляем заявку...",
      continueAuthorization: "Отправить заявку владельцу",
      splitPaymentText: "Онлайн оплачивается только комиссия Sharmar — после одобрения владельцем. Стоимость поездки оплачивается непосредственно владельцу во время поездки.",
    };
  }
  if (lang === "me") {
    return {
      payOnlineNow: "Platite online nakon odobrenja",
      priceEstimateText: "Procjena se ažurira prema odabranoj ruti. Online se plaća samo naknada za rezervaciju — nakon odobrenja vlasnika.",
      secureAuthorization: "1. Prvo odluka vlasnika",
      secureAuthorizationText: "Sada se ništa ne naplaćuje. Vlasnik odgovara u zadatom roku.",
      ownerConfirms: "2. Zatim online plaćanje naknade",
      ownerConfirmsText: "Nakon odobrenja stiže email sa linkom za plaćanje Sharmar naknade. Rezervacija je potvrđena nakon te uplate.",
      captureAfterApproval: "3. Vožnju plaćate vlasniku",
      captureAfterApprovalText: "Cijena vožnje se ne naplaćuje online: plaćate je vlasniku tokom vožnje. Kontakt vlasnika stiže nakon plaćanja naknade.",
      preparing: "Šaljemo zahtjev...",
      continueAuthorization: "Pošalji zahtjev vlasniku",
      splitPaymentText: "Online se plaća samo Sharmar naknada — nakon odobrenja vlasnika. Cijena vožnje plaća se direktno vlasniku tokom vožnje.",
    };
  }
  return {
    payOnlineNow: "Pay online after approval",
    priceEstimateText: "The estimate updates from the selected route. Only the booking fee is paid online — after the owner approves.",
    secureAuthorization: "1. The owner decides first",
    secureAuthorizationText: "Nothing is charged now. The owner replies within the set time.",
    ownerConfirms: "2. Then the fee is paid online",
    ownerConfirmsText: "Once approved, you get an email with a link to pay the Sharmar fee. The booking is confirmed after that payment.",
    captureAfterApproval: "3. You pay the owner for the trip",
    captureAfterApprovalText: "The trip price is not charged online: you pay it to the owner during the trip. The owner's contacts come after the fee is paid.",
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
