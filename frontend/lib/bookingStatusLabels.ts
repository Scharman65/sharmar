// Human labels for booking request, slot and payment statuses (ADR-0003 §5 plus legacy values).

type Lang = "en" | "ru" | "me";

const LABELS: Record<string, Record<Lang, string>> = {
  // ADR-0003 booking request statuses
  awaiting_payment: { en: "Awaiting booking fee payment", ru: "Ожидает оплаты сбора", me: "Čeka plaćanje naknade" },
  pending_owner: { en: "Waiting for owner decision", ru: "Ожидает решения владельца", me: "Čeka odluku vlasnika" },
  approved_awaiting_payment: {
    en: "Approved, awaiting booking fee payment",
    ru: "Одобрено, ожидает оплаты сбора",
    me: "Odobreno, čeka plaćanje naknade",
  },
  confirmed: { en: "Confirmed", ru: "Подтверждено", me: "Potvrđeno" },
  completed: { en: "Completed", ru: "Завершено", me: "Završeno" },
  declined: { en: "Declined", ru: "Отклонено", me: "Odbijeno" },
  owner_expired: { en: "Owner did not reply in time", ru: "Владелец не ответил вовремя", me: "Vlasnik nije odgovorio na vrijeme" },
  payment_expired: { en: "Payment time expired", ru: "Срок оплаты истёк", me: "Rok za plaćanje je istekao" },
  paid_conflict: { en: "Paid, slot conflict — support will contact you", ru: "Оплачено, но время уже занято — поддержка свяжется с вами", me: "Plaćeno, konflikt termina — podrška će vas kontaktirati" },
  cancelled: { en: "Cancelled", ru: "Отменено", me: "Otkazano" },
  // Slot statuses
  hold: { en: "Slot held", ru: "Время удерживается", me: "Termin zadržan" },
  expired: { en: "Expired", ru: "Истекло", me: "Isteklo" },
  // Payment statuses
  succeeded: { en: "Booking fee received", ru: "Сбор за бронирование получен", me: "Naknada za rezervaciju primljena" },
  canceled: { en: "Payment canceled", ru: "Платёж отменён", me: "Plaćanje otkazano" },
  failed: { en: "Payment failed", ru: "Платёж не прошёл", me: "Plaćanje nije uspjelo" },
  // Legacy values (kept so old records still render)
  paid_pending_owner: { en: "Waiting for owner decision", ru: "Ожидает решения владельца", me: "Čeka odluku vlasnika" },
  deposit_paid: { en: "Booking fee paid", ru: "Сбор за бронирование оплачен", me: "Naknada za rezervaciju plaćena" },
  approved: { en: "Approved", ru: "Одобрено", me: "Odobreno" },
  pending: { en: "Pending", ru: "В обработке", me: "U obradi" },
  new: { en: "New request", ru: "Новая заявка", me: "Novi zahtjev" },
  requires_capture: { en: "Awaiting capture", ru: "Ожидает списания", me: "Čeka naplatu" },
};

const UNKNOWN: Record<Lang, string> = { en: "Unknown", ru: "Неизвестно", me: "Nepoznato" };

export function bookingStatusLabel(lang: string, status: string | null | undefined): string {
  const l: Lang = lang === "ru" || lang === "me" ? lang : "en";
  const s = String(status || "").trim();
  if (!s) return UNKNOWN[l];
  return LABELS[s]?.[l] ?? s;
}
