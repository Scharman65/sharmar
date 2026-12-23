// Publication guard for translations (audit 23.12.2026). On staging the EN version of a published boat had a
// Russian description and three published routes had Russian titles in EN: the admin saved untranslated text
// and publication only checked that a title and slug existed. A text counts as untranslated when:
//  - the EN or ME version contains Cyrillic letters (Montenegrin is written in Latin on Sharmar);
//  - the RU version of a description has a long Latin-only text (owner wrote in English, never translated);
//  - the ME version of a description is identical to the EN one.
// Brand and model names in RU titles (e.g. "Beneteau Swift Trawler 44") are fine and are not checked.

export type TranslationLocale = "en" | "ru" | "sr-Latn-ME";
export type TextRow = { locale: string | null } & Record<string, unknown>;

const CYRILLIC = /[А-Яа-яЁё]/;

function text(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value) || (value && typeof value === "object")) return JSON.stringify(value);
  return "";
}

function latinLetters(value: string): number {
  return (value.match(/[A-Za-z]/g) || []).length;
}

/**
 * Locales whose text looks untranslated.
 * @param titleFields fields with names (checked for Cyrillic in EN/ME only)
 * @param bodyFields longer texts (all three checks)
 */
export function untranslatedLocales(rows: TextRow[], titleFields: string[], bodyFields: string[]): TranslationLocale[] {
  const byLocale = new Map<string, TextRow>();
  for (const row of rows) if (row.locale && !byLocale.has(row.locale)) byLocale.set(row.locale, row);
  const result = new Set<TranslationLocale>();

  for (const locale of ["en", "sr-Latn-ME"] as const) {
    const row = byLocale.get(locale);
    if (!row) continue;
    if ([...titleFields, ...bodyFields].some((field) => CYRILLIC.test(text(row[field])))) result.add(locale);
  }

  const ru = byLocale.get("ru");
  if (ru && bodyFields.some((field) => {
    const value = text(ru[field]);
    return value.length > 0 && !CYRILLIC.test(value) && latinLetters(value) >= 25;
  })) {
    result.add("ru");
  }

  const en = byLocale.get("en");
  const me = byLocale.get("sr-Latn-ME");
  if (en && me && bodyFields.some((field) => {
    const value = text(me[field]);
    return latinLetters(value) >= 40 && value === text(en[field]);
  })) {
    result.add("sr-Latn-ME");
  }

  return (["en", "ru", "sr-Latn-ME"] as const).filter((locale) => result.has(locale));
}

type RawCms = { db: { connection: { raw(sql: string, bindings?: unknown[]): Promise<unknown> } } };

function rowsOf(result: unknown): TextRow[] {
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: TextRow[] }).rows;
  }
  return [];
}

/** Draft rows are what publication copies, so they are the ones checked. */
export async function boatUntranslatedLocales(cms: RawCms, documentId: string): Promise<TranslationLocale[]> {
  const result = await cms.db.connection.raw(
    "select locale, title, description from public.boats where document_id = ? and published_at is null",
    [documentId]
  );
  return untranslatedLocales(rowsOf(result), ["title"], ["description"]);
}

export async function routeUntranslatedLocales(cms: RawCms, documentId: string): Promise<TranslationLocale[]> {
  const result = await cms.db.connection.raw(
    "select locale, title, meeting_point, short_description, full_description, included_services from public.experiences where document_id = ? and published_at is null",
    [documentId]
  );
  return untranslatedLocales(
    rowsOf(result),
    ["title", "meeting_point"],
    ["short_description", "full_description", "included_services"]
  );
}
