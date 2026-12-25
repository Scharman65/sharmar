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
  paidConflict: PaymentErrorText;
};

const COPY: Record<PaymentErrorLang, Copy> = {
  ru: {
    paidConflict: {
      title: "Оплата получена, но бронь не подтверждена",
      text: "Пока проходила оплата, это время стало недоступно. Комиссию вернём на вашу карту, поддержка Sharmar свяжется с вами по email.",
    },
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
    paidConflict: {
      title: "Uplata je primljena, ali rezervacija nije potvrđena",
      text: "Dok je plaćanje trajalo, termin je postao nedostupan. Naknadu vraćamo na vašu karticu; Sharmar podrška će vam pisati emailom.",
    },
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
    paidConflict: {
      title: "Payment received, but the booking is not confirmed",
      text: "The time became unavailable while you were paying. We will refund the fee to your card; Sharmar support will email you.",
    },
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

  if (c === "payments_disabled" || c === "dodo_not_configured") return copy.disabled;
  if (status === "paid_conflict") return copy.paidConflict;
  if (c === "already_paid") return copy.alreadyPaid;
  if (c === "payment_window_over" || c === "hold_expired") return copy.expired;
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

// After the guest comes back from the Dodo checkout. The booking is confirmed by Dodo's notification to the
// server, usually within seconds; until then the page waits instead of offering to pay again.
export type PaymentReturnState = "waiting" | "confirmed" | "conflict" | "slow" | "failed";

const RETURN_COPY: Record<PaymentErrorLang, Record<PaymentReturnState, PaymentErrorText>> = {
  ru: {
    waiting: { title: "Платёж получен — подтверждаем бронь", text: "Обычно это занимает до минуты. Не закрывайте страницу и не платите повторно." },
    confirmed: { title: "Бронь подтверждена", text: "Комиссия оплачена. Письмо с контактами владельца уже отправлено вам на email." },
    conflict: COPY.ru.paidConflict,
    slow: {
      title: "Подтверждение задерживается",
      text: "Платить повторно не нужно. Письмо о подтверждении придёт на email в течение нескольких минут; если нет — напишите в поддержку Sharmar, указав номер заявки.",
    },
    failed: { title: "Оплата не прошла", text: "Деньги не списаны. Можно попробовать ещё раз, пока не истёк срок оплаты." },
  },
  me: {
    waiting: { title: "Uplata primljena — potvrđujemo rezervaciju", text: "Obično traje do minut. Ne zatvarajte stranicu i ne plaćajte ponovo." },
    confirmed: { title: "Rezervacija je potvrđena", text: "Naknada je plaćena. Email sa kontaktom vlasnika vam je već poslat." },
    conflict: COPY.me.paidConflict,
    slow: {
      title: "Potvrda kasni",
      text: "Ne plaćajte ponovo. Email sa potvrdom stiže za nekoliko minuta; ako ne stigne, pišite Sharmar podršci uz broj zahtjeva.",
    },
    failed: { title: "Plaćanje nije uspjelo", text: "Novac nije skinut. Možete pokušati ponovo dok rok za plaćanje traje." },
  },
  en: {
    waiting: { title: "Payment received — confirming your booking", text: "This usually takes up to a minute. Please keep this page open and do not pay again." },
    confirmed: { title: "Booking confirmed", text: "The fee is paid. An email with the owner's contacts has been sent to you." },
    conflict: COPY.en.paidConflict,
    slow: {
      title: "The confirmation is taking longer",
      text: "Do not pay again. The confirmation email will arrive within a few minutes; if it does not, contact Sharmar support with your request number.",
    },
    failed: { title: "The payment did not go through", text: "Nothing was charged. You can try again while the payment window is open." },
  },
};

export function paymentReturnText(lang: PaymentErrorLang, state: PaymentReturnState): PaymentErrorText {
  return (RETURN_COPY[lang] ?? RETURN_COPY.en)[state];
}

// Dodo appends ?payment_id=…&status=… to the return URL; we add returned=1 ourselves.
export function paymentReturnFromSearch(search: string): { returned: boolean; failed: boolean } {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const returned = q.get("returned") === "1";
  const status = String(q.get("status") || "").toLowerCase();
  return { returned, failed: returned && (status === "failed" || status === "cancelled" || status === "canceled") };
}

export function returnStateForStatus(status: string | null | undefined): PaymentReturnState | null {
  const s = String(status || "");
  if (s === "confirmed" || s === "completed") return "confirmed";
  if (s === "paid_conflict") return "conflict";
  return null;
}
