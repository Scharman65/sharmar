// Guest-facing explanations for a payment page that cannot open a payment.
// Technical codes stay out of the main text; the page may show the code small, for support.

export type PaymentErrorLang = "en" | "ru" | "me";

export type PaymentErrorText = { title: string; text: string };

type Copy = {
  disabled: PaymentErrorText;
  ownerApproval: PaymentErrorText;
  expired: PaymentErrorText;
  alreadyPaid: PaymentErrorText;
  closed: PaymentErrorText;
  notFound: PaymentErrorText;
  generic: PaymentErrorText;
};

const COPY: Record<PaymentErrorLang, Copy> = {
  ru: {
    disabled: {
      title: "Онлайн-оплата временно недоступна",
      text: "Ваша заявка сохранена. Попробуйте открыть эту ссылку позже или напишите в поддержку Sharmar, указав номер заявки.",
    },
    ownerApproval: {
      title: "Заявка ещё ждёт решения владельца",
      text: "Оплата откроется после одобрения. Мы пришлём ссылку на оплату по email.",
    },
    expired: {
      title: "Срок оплаты истёк",
      text: "Время, отведённое на оплату, закончилось, и даты освобождены. Вы можете отправить новую заявку на странице лодки.",
    },
    alreadyPaid: {
      title: "Комиссия уже оплачена",
      text: "Повторная оплата не нужна. Подтверждение и контакты владельца отправлены вам по email.",
    },
    closed: {
      title: "Заявка закрыта",
      text: "По этой заявке оплата больше не принимается. Вы можете отправить новую заявку на странице лодки.",
    },
    notFound: {
      title: "Заявка не найдена",
      text: "Проверьте ссылку из письма или напишите в поддержку Sharmar.",
    },
    generic: {
      title: "Не удалось открыть оплату",
      text: "Обновите страницу через минуту. Если ошибка повторится, напишите в поддержку Sharmar, указав номер заявки.",
    },
  },
  me: {
    disabled: {
      title: "Online plaćanje je privremeno nedostupno",
      text: "Vaš zahtjev je sačuvan. Pokušajte kasnije ili kontaktirajte Sharmar podršku uz broj zahtjeva.",
    },
    ownerApproval: {
      title: "Zahtjev još čeka odluku vlasnika",
      text: "Plaćanje se otvara nakon odobrenja. Link za plaćanje šaljemo emailom.",
    },
    expired: {
      title: "Rok za plaćanje je istekao",
      text: "Vrijeme za plaćanje je isteklo i termin je oslobođen. Možete poslati novi zahtjev na stranici broda.",
    },
    alreadyPaid: {
      title: "Naknada je već plaćena",
      text: "Ponovno plaćanje nije potrebno. Potvrda i kontakt vlasnika poslati su vam emailom.",
    },
    closed: {
      title: "Zahtjev je zatvoren",
      text: "Za ovaj zahtjev plaćanje više nije moguće. Možete poslati novi zahtjev na stranici broda.",
    },
    notFound: {
      title: "Zahtjev nije pronađen",
      text: "Provjerite link iz emaila ili kontaktirajte Sharmar podršku.",
    },
    generic: {
      title: "Plaćanje nije moguće otvoriti",
      text: "Osvježite stranicu za minut. Ako se greška ponovi, kontaktirajte Sharmar podršku uz broj zahtjeva.",
    },
  },
  en: {
    disabled: {
      title: "Online payment is temporarily unavailable",
      text: "Your request is saved. Try this link again later or contact Sharmar support with your request number.",
    },
    ownerApproval: {
      title: "The owner has not decided yet",
      text: "Payment opens after approval. We will email you the payment link.",
    },
    expired: {
      title: "The payment deadline has passed",
      text: "The time to pay has run out and the dates were released. You can send a new request from the boat page.",
    },
    alreadyPaid: {
      title: "The fee is already paid",
      text: "No second payment is needed. The confirmation and the owner's contacts were sent to you by email.",
    },
    closed: {
      title: "This request is closed",
      text: "Payment is no longer accepted for this request. You can send a new request from the boat page.",
    },
    notFound: {
      title: "Request not found",
      text: "Check the link in your email or contact Sharmar support.",
    },
    generic: {
      title: "Could not open the payment",
      text: "Refresh the page in a minute. If it happens again, contact Sharmar support with your request number.",
    },
  },
};

export function paymentErrorText(
  lang: PaymentErrorLang,
  code: string | null | undefined,
  requestStatus?: string | null
): PaymentErrorText {
  const copy = COPY[lang] ?? COPY.en;
  const c = String(code || "").trim();
  const status = String(requestStatus || "").trim();

  if (c === "payments_disabled") return copy.disabled;
  if (c === "owner_approval_required" || status === "pending_owner") return copy.ownerApproval;
  if (c === "booking_request_not_found") return copy.notFound;
  if (c === "booking_not_payable" || status) {
    if (status === "payment_expired" || status === "owner_expired" || status === "expired") return copy.expired;
    if (status === "confirmed" || status === "completed") return copy.alreadyPaid;
    if (status === "declined" || status === "cancelled") return copy.closed;
    if (c === "booking_not_payable") return copy.closed;
  }
  return copy.generic;
}
