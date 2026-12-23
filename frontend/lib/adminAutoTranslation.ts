// Texts for the automatic translation status shown on each boat card in the admin (stage A).
import { publishBlockerText } from "./adminPublishBlockers";

export type AutoLang = "ru" | "en" | "me";
export type TranslationJob = {
  boatDocumentId: string;
  sourceLocale: string | null;
  status: "pending" | "done" | "needs_review" | "needs_source" | "failed";
  lastError: string | null;
  warnings: string[];
  requestedBy: string;
  model: string | null;
  attempts: number;
  translatedAt: string | null;
  running: boolean;
};

const LOCALE: Record<string, string> = { ru: "RU", en: "EN", "sr-Latn-ME": "ME" };

const T = {
  ru: {
    title: "Переводы",
    notConfigured: "Автоперевод выключен на сервере.",
    none: "Ещё не переводилось автоматически. Перевод начнётся сам, когда владелец отправит лодку на проверку.",
    running: "Переводится…",
    pending: "В очереди на перевод.",
    done: (from: string, when: string, by: string) => `Переведено ИИ из ${from} · ${when}${by === "admin" ? " · по запросу админа" : ""}. Проверьте тексты перед публикацией.`,
    needsReview: (from: string, when: string) => `Переведено ИИ из ${from} · ${when}, но остались места без перевода:`,
    needsSource: "Лодка уже на нескольких языках. Выберите язык, на котором текст правильный, и нажмите «Перевести заново».",
    failed: (error: string, attempts: number) => `Перевод не удался (${error}), попыток: ${attempts}. Нажмите «Перевести заново».`,
    from: "Переводить с",
    run: "Перевести заново (ИИ)",
    runDone: "Готово: тексты переведены. Проверьте их и публикуйте.",
    runNeedsReview: "Переведено, но проверьте места без перевода.",
    routeMissing: (id: string) => `У маршрута ${id} нет текста на исходном языке — его не переводили.`,
    errors: {
      auto_translation_not_configured: "Автоперевод выключен на сервере.",
      translation_busy: "Перевод уже идёт, подождите минуту.",
      translation_not_found: "Лодка не найдена.",
      translation_archived: "Лодка в архиве.",
      openai_timeout: "Сервис перевода не ответил вовремя. Попробуйте ещё раз.",
      missing_permission: "Нет прав на переводы.",
    } as Record<string, string>,
  },
  en: {
    title: "Translations",
    notConfigured: "Automatic translation is switched off on the server.",
    none: "Not translated automatically yet. It starts by itself when the owner sends the boat for review.",
    running: "Translating…",
    pending: "Waiting to be translated.",
    done: (from: string, when: string, by: string) => `Translated by AI from ${from} · ${when}${by === "admin" ? " · requested by admin" : ""}. Check the texts before publishing.`,
    needsReview: (from: string, when: string) => `Translated by AI from ${from} · ${when}, but some text is still untranslated:`,
    needsSource: "The boat is already in several languages. Choose the language with the correct text and press “Translate again”.",
    failed: (error: string, attempts: number) => `Translation failed (${error}), attempts: ${attempts}. Press “Translate again”.`,
    from: "Translate from",
    run: "Translate again (AI)",
    runDone: "Done: texts translated. Check them and publish.",
    runNeedsReview: "Translated, but check the untranslated places.",
    routeMissing: (id: string) => `Route ${id} has no text in the source language and was not translated.`,
    errors: {
      auto_translation_not_configured: "Automatic translation is switched off on the server.",
      translation_busy: "A translation is already running, wait a minute.",
      translation_not_found: "Boat not found.",
      translation_archived: "The boat is archived.",
      openai_timeout: "The translation service did not answer in time. Try again.",
      missing_permission: "No permission for translations.",
    } as Record<string, string>,
  },
  me: {
    title: "Prevodi",
    notConfigured: "Automatski prevod je isključen na serveru.",
    none: "Još nije automatski prevedeno. Prevod počinje sam kada vlasnik pošalje plovilo na provjeru.",
    running: "Prevodi se…",
    pending: "Čeka na prevod.",
    done: (from: string, when: string, by: string) => `Prevela vještačka inteligencija sa ${from} · ${when}${by === "admin" ? " · na zahtjev admina" : ""}. Provjerite tekstove prije objave.`,
    needsReview: (from: string, when: string) => `Prevedeno sa ${from} · ${when}, ali je dio teksta ostao neprevedan:`,
    needsSource: "Plovilo je već na više jezika. Izaberite jezik sa ispravnim tekstom i pritisnite „Prevedi ponovo“.",
    failed: (error: string, attempts: number) => `Prevod nije uspio (${error}), pokušaja: ${attempts}. Pritisnite „Prevedi ponovo“.`,
    from: "Prevodi sa",
    run: "Prevedi ponovo (AI)",
    runDone: "Gotovo: tekstovi su prevedeni. Provjerite ih i objavite.",
    runNeedsReview: "Prevedeno, ali provjerite neprevedena mjesta.",
    routeMissing: (id: string) => `Ruta ${id} nema tekst na izvornom jeziku i nije prevedena.`,
    errors: {
      auto_translation_not_configured: "Automatski prevod je isključen na serveru.",
      translation_busy: "Prevod je već u toku, sačekajte minut.",
      translation_not_found: "Plovilo nije pronađeno.",
      translation_archived: "Plovilo je arhivirano.",
      openai_timeout: "Servis za prevod nije odgovorio na vrijeme. Pokušajte ponovo.",
      missing_permission: "Nema prava za prevode.",
    } as Record<string, string>,
  },
};

export function autoTranslationTexts(lang: AutoLang) {
  return T[lang];
}

export function localeShort(locale: string | null | undefined): string {
  return locale ? LOCALE[locale] ?? locale : "—";
}

export function warningLines(job: TranslationJob, lang: AutoLang, routeTitle: (id: string) => string | null): string[] {
  return job.warnings.map((warning) => {
    if (warning.startsWith("route_source_missing:")) {
      const id = warning.split(":")[1] ?? "";
      return T[lang].routeMissing(routeTitle(id) ? `«${routeTitle(id)}»` : id);
    }
    return publishBlockerText(warning, lang, routeTitle);
  });
}

export function statusLine(job: TranslationJob | null, configured: boolean, lang: AutoLang, when: (iso: string | null) => string): string {
  const t = T[lang];
  if (!configured && !job) return t.notConfigured;
  if (!job) return t.none;
  if (job.running) return t.running;
  switch (job.status) {
    case "done":
      return t.done(localeShort(job.sourceLocale), when(job.translatedAt), job.requestedBy);
    case "needs_review":
      return t.needsReview(localeShort(job.sourceLocale), when(job.translatedAt));
    case "needs_source":
      return t.needsSource;
    case "failed":
      return t.failed(job.lastError || "error", job.attempts);
    default:
      return t.pending;
  }
}

export function runErrorText(code: string, lang: AutoLang): string {
  const t = T[lang];
  if (t.errors[code]) return t.errors[code];
  return t.failed(code, 1);
}

/** Translation problems to show among the boat card's blockers (empty when translated or never translated). */
export function translationProblemLines(job: TranslationJob | null, lang: AutoLang, routeTitle: (id: string) => string | null): string[] {
  if (!job) return [];
  // "needs_source" (older boat in several languages) is not a problem by itself: the publication check still
  // catches untranslated text, and the translation block explains how to translate again.
  if (job.status === "failed") return [T[lang].failed(job.lastError || "error", job.attempts)];
  if (job.status === "needs_review") return warningLines(job, lang, routeTitle);
  return [];
}
