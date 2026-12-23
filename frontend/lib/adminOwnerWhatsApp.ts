// WhatsApp, free stage (decision 23.12.2026): while no code service is configured, the Sharmar admin writes to
// the owner in WhatsApp and then marks the number as confirmed. These helpers build the "write in WhatsApp"
// link with a ready text in the owner's language.

export type OwnerContactLang = "ru" | "en" | "me";

const CONFIRM_TEXT: Record<OwnerContactLang, string> = {
  ru: "Здравствуйте! Это администратор Sharmar. Подтверждаем ваш номер WhatsApp для профиля владельца на sharmar.me. Пожалуйста, ответьте на это сообщение.",
  en: "Hello! This is the Sharmar admin. We are confirming your WhatsApp number for your owner profile on sharmar.me. Please reply to this message.",
  me: "Zdravo! Ovo je administrator Sharmar. Potvrđujemo vaš WhatsApp broj za profil vlasnika na sharmar.me. Molimo odgovorite na ovu poruku.",
};

export function ownerContactLang(value: unknown): OwnerContactLang {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (text.startsWith("ru")) return "ru";
  if (text === "me" || text.startsWith("sr") || text.startsWith("cnr") || text.startsWith("hr") || text.startsWith("bs")) {
    return "me";
  }
  return "en";
}

/** Digits of an international number, or null when it cannot be a WhatsApp number (needs the country code). */
export function whatsappDigits(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  else if (!raw.startsWith("+")) return null;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function ownerWhatsAppConfirmLink(number: unknown, preferredLanguage: unknown): string | null {
  const digits = whatsappDigits(number);
  if (!digits) return null;
  const text = CONFIRM_TEXT[ownerContactLang(preferredLanguage)];
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
