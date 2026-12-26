// Trip length in words with the right plural: "1 час / 2 часа / 5 часов", "1 sat / 2 sata / 5 sati", "1 hour / 2 hours".
// Fractions take the "few" form in Russian and Montenegrin ("1,5 часа", "1,5 sata").

type Lang = "ru" | "me" | "en";

function slavicForm(n: number, one: string, few: string, many: string): string {
  if (!Number.isInteger(n)) return few;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** "" when the value is missing or not a positive number. */
export function durationText(hours: unknown, lang: string): string {
  const n = typeof hours === "number" ? hours : typeof hours === "string" && hours.trim() ? Number(hours) : NaN;
  if (!Number.isFinite(n) || n <= 0) return "";
  const l: Lang = lang === "ru" || lang === "me" ? lang : "en";
  if (l === "ru") return `${String(n).replace(".", ",")} ${slavicForm(n, "час", "часа", "часов")}`;
  if (l === "me") return `${String(n).replace(".", ",")} ${slavicForm(n, "sat", "sata", "sati")}`;
  return `${n} ${n === 1 ? "hour" : "hours"}`;
}
