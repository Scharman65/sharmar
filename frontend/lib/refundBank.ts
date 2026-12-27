// Fee refund to a bank account (decisions 27.12.2026): texts and checks of the guest's secure IBAN form.
// The CMS checks everything again; the same IBAN rule here only shows a typo before sending.
import type { Lang } from "@/i18n";

export const REFUND_BANK_TOKEN = /^\d{1,10}\.[A-Za-z0-9_-]{32}$/;
export const REFUND_COMPANY = "ORNOVA WELLNESS DOO";

export type RefundBankState = "open" | "expired" | "submitted" | "paid" | "cancelled";
export type RefundBankView = {
  state: RefundBankState;
  reference: string | null;
  fee: number | null;
  currency: string;
  expiresAt: string | null;
  ibanLast4: string | null;
};

// ISO 13616: two letters, two check digits, 11–30 letters or digits, remainder 1 after moving the first four.
export function normalizeIban(raw: string): string | null {
  if (typeof raw !== "string" || raw.length > 64) return null;
  const iban = raw.replace(/[\s\-.]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const digits = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1 ? iban : null;
}

export function feeText(fee: number | null, currency: string): string {
  if (fee === null || !Number.isFinite(fee)) return "";
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(fee).replace(/\s/g, " ")} ${currency}`;
}

const DATE_LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-GB", me: "sr-Latn-ME" };
export function untilText(iso: string | null, lang: Lang): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return "";
  return new Intl.DateTimeFormat(DATE_LOCALE[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Podgorica" }).format(new Date(ms));
}

const COPY = {
  ru: {
    pageTitle: "Возврат сбора на банковский счёт",
    intro: (fee: string) =>
      `Вернуть сбор за бронирование${fee ? ` ${fee}` : ""} на карту через платёжную систему не получается, поэтому ${REFUND_COMPANY} переведёт его на ваш банковский счёт.`,
    booking: "Бронь",
    amount: "Сумма",
    until: (d: string) => `Ссылка действует до ${d} и работает один раз.`,
    holder: "Имя владельца счёта",
    holderHint: "Как в банке, латиницей или кириллицей.",
    iban: "IBAN",
    ibanHint: "Например: ME25 5050 0001 2345 6789 51. Его можно найти в приложении банка.",
    confirm: "Я подтверждаю, что это мой счёт и данные верны.",
    submit: "Отправить",
    safety: "Мы никогда не спрашиваем данные карты, пароли или коды из SMS.",
    privacy: "Счёт хранится только в зашифрованном виде и удаляется через 30 дней после перевода.",
    privacyLink: "Конфиденциальность",
    after: "Перевод делаем в течение 10 рабочих дней; вы получите письмо, когда деньги будут отправлены.",
    done: (last4: string) => `Спасибо! Счёт, который заканчивается на ${last4}, получен. Перевод — в течение 10 рабочих дней, мы напишем, когда деньги будут отправлены.`,
    states: {
      expired: "Срок действия ссылки истёк. Напишите в поддержку Sharmar, и мы пришлём новую.",
      submitted: (last4: string) => `Счёт уже указан (заканчивается на ${last4}). Мы напишем, когда деньги будут отправлены.`,
      paid: (last4: string) => `Сбор уже переведён на счёт, который заканчивается на ${last4}.`,
      cancelled: "Эта ссылка больше не действует: мы прислали вам новую. Используйте ссылку из последнего письма.",
    },
    invalid: "Ссылка не найдена. Проверьте, что она скопирована полностью, или напишите в поддержку Sharmar.",
    failed: "Сейчас не получается открыть страницу. Попробуйте через несколько минут.",
    errors: {
      invalid_iban: "IBAN указан с ошибкой: проверьте цифры и буквы.",
      invalid_holder: "Укажите имя владельца счёта.",
      confirm_required: "Подтвердите, что это ваш счёт.",
      refund_link_used: "Счёт по этой ссылке уже указан.",
      refund_link_expired: "Срок действия ссылки истёк. Напишите в поддержку Sharmar.",
      refund_link_invalid: "Ссылка не найдена.",
      generic: "Не получилось отправить. Попробуйте ещё раз через несколько минут.",
    } as Record<string, string>,
  },
  me: {
    pageTitle: "Povrat naknade na bankovni račun",
    intro: (fee: string) =>
      `Naknadu za rezervaciju${fee ? ` ${fee}` : ""} nije moguće vratiti na karticu preko platnog sistema, pa će je ${REFUND_COMPANY} uplatiti na vaš bankovni račun.`,
    booking: "Rezervacija",
    amount: "Iznos",
    until: (d: string) => `Veza važi do ${d} i može se koristiti jednom.`,
    holder: "Ime vlasnika računa",
    holderHint: "Kao u banci, latinicom ili ćirilicom.",
    iban: "IBAN",
    ibanHint: "Na primjer: ME25 5050 0001 2345 6789 51. Možete ga naći u aplikaciji banke.",
    confirm: "Potvrđujem da je ovo moj račun i da su podaci tačni.",
    submit: "Pošalji",
    safety: "Nikada ne tražimo podatke kartice, lozinke ili kodove iz SMS-a.",
    privacy: "Račun se čuva samo šifrovan i briše se 30 dana nakon uplate.",
    privacyLink: "Privatnost",
    after: "Uplatu vršimo u roku od 10 radnih dana; dobićete poruku kada novac bude poslat.",
    done: (last4: string) => `Hvala! Račun koji se završava na ${last4} je primljen. Uplata u roku od 10 radnih dana, javićemo kada novac bude poslat.`,
    states: {
      expired: "Veza je istekla. Pišite podršci Sharmar-a i poslaćemo novu.",
      submitted: (last4: string) => `Račun je već unesen (završava se na ${last4}). Javićemo kada novac bude poslat.`,
      paid: (last4: string) => `Naknada je već uplaćena na račun koji se završava na ${last4}.`,
      cancelled: "Ova veza više ne važi: poslali smo vam novu. Koristite vezu iz posljednje poruke.",
    },
    invalid: "Veza nije pronađena. Provjerite da je kopirana cijela ili pišite podršci Sharmar-a.",
    failed: "Stranica se trenutno ne može otvoriti. Pokušajte za nekoliko minuta.",
    errors: {
      invalid_iban: "IBAN nije ispravan: provjerite cifre i slova.",
      invalid_holder: "Unesite ime vlasnika računa.",
      confirm_required: "Potvrdite da je ovo vaš račun.",
      refund_link_used: "Račun je već unesen preko ove veze.",
      refund_link_expired: "Veza je istekla. Pišite podršci Sharmar-a.",
      refund_link_invalid: "Veza nije pronađena.",
      generic: "Slanje nije uspjelo. Pokušajte ponovo za nekoliko minuta.",
    } as Record<string, string>,
  },
  en: {
    pageTitle: "Fee refund to a bank account",
    intro: (fee: string) =>
      `The booking fee${fee ? ` of ${fee}` : ""} cannot go back to your card through the payment provider, so ${REFUND_COMPANY} will transfer it to your bank account.`,
    booking: "Booking",
    amount: "Amount",
    until: (d: string) => `The link works once and until ${d}.`,
    holder: "Account holder's name",
    holderHint: "As your bank has it.",
    iban: "IBAN",
    ibanHint: "For example: ME25 5050 0001 2345 6789 51. You can find it in your banking app.",
    confirm: "I confirm this is my account and the details are correct.",
    submit: "Send",
    safety: "We never ask for card details, passwords or SMS codes.",
    privacy: "The account is stored only encrypted and erased 30 days after the transfer.",
    privacyLink: "Privacy",
    after: "We make the transfer within 10 working days; you will get an e-mail when the money has been sent.",
    done: (last4: string) => `Thank you! The account ending in ${last4} has been received. The transfer follows within 10 working days; we will write when the money has been sent.`,
    states: {
      expired: "This link has expired. Write to Sharmar support and we will send a new one.",
      submitted: (last4: string) => `The account has already been given (ending in ${last4}). We will write when the money has been sent.`,
      paid: (last4: string) => `The fee has already been transferred to the account ending in ${last4}.`,
      cancelled: "This link no longer works: we sent you a new one. Please use the link from the latest e-mail.",
    },
    invalid: "Link not found. Check that it was copied in full, or write to Sharmar support.",
    failed: "The page cannot be opened right now. Please try again in a few minutes.",
    errors: {
      invalid_iban: "The IBAN is not valid: please check the digits and letters.",
      invalid_holder: "Please enter the account holder's name.",
      confirm_required: "Please confirm this is your account.",
      refund_link_used: "An account has already been given through this link.",
      refund_link_expired: "This link has expired. Please write to Sharmar support.",
      refund_link_invalid: "Link not found.",
      generic: "Sending failed. Please try again in a few minutes.",
    } as Record<string, string>,
  },
} as const;

export function refundBankCopy(lang: Lang) {
  return COPY[lang] ?? COPY.en;
}

export function refundBankErrorText(code: string | null | undefined, lang: Lang): string {
  const c = refundBankCopy(lang);
  return (code && c.errors[code]) || c.errors.generic;
}

export function refundBankStateText(view: RefundBankView, lang: Lang): string {
  const c = refundBankCopy(lang).states;
  const last4 = view.ibanLast4 || "····";
  if (view.state === "expired") return c.expired;
  if (view.state === "submitted") return c.submitted(last4);
  if (view.state === "paid") return c.paid(last4);
  if (view.state === "cancelled") return c.cancelled;
  return "";
}
