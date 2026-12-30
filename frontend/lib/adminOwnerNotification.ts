// After an admin decision the CMS reports whether the owner was e-mailed (28.12.2026): "sent", "failed",
// "skipped:<reason>" or nothing (decisions that do not e-mail the owner).
type Lang = "ru" | "en" | "me";

const TEXT: Record<Lang, { sent: string; notSent: string }> = {
  ru: {
    sent: "Владельцу отправлено письмо.",
    notSent: "Письмо владельцу не отправлено — сообщите ему сами (WhatsApp или email).",
  },
  en: {
    sent: "The owner has been e-mailed.",
    notSent: "The owner was not e-mailed — please tell them yourself (WhatsApp or e-mail).",
  },
  me: {
    sent: "Vlasniku je poslat e-mail.",
    notSent: "Vlasniku nije poslat e-mail — obavijestite ga sami (WhatsApp ili e-mail).",
  },
};

function asLang(value: string): Lang {
  return value === "en" || value === "me" ? value : "ru";
}

/** Sentence to append to the admin's success message, or "" when the decision does not e-mail the owner. */
export function ownerNotificationText(value: unknown, lang: string): string {
  if (typeof value !== "string" || !value) return "";
  const text = TEXT[asLang(lang)];
  return value === "sent" ? text.sent : text.notSent;
}
