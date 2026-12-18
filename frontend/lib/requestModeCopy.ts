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
    };
  }
  return {
    payOnlineNow: "Pay online after approval",
    priceEstimateText: "The estimate updates from the selected route. Only the booking fee is paid online — after the owner approves.",
    secureAuthorization: "Owner decides first",
    secureAuthorizationText: "Nothing is charged now. The owner replies within the set time; once approved, you get an email with a link to pay the Sharmar fee.",
    preparing: "Sending request...",
    continueAuthorization: "Send request to owner",
  };
}
