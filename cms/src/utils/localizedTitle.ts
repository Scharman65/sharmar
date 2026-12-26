// Names of boats, marinas and routes in the reader's language (26.12.2026).
//
// A booking request, a slot or a boat link points at one locale row of a localized document — whichever row the
// guest happened to book from. Texts for a person must use that person's language instead, so the name is taken
// from the row of the same document in that locale (published row first) and falls back to the linked row.
//
// Table, column and alias are fixed names from the code, never user input; the language is a SQL expression
// (a bound "?" or a column) that is mapped to the CMS locale codes here.

/** The site's languages are en / ru / me; the CMS stores Montenegrin as sr-Latn-ME. Anything else reads English. */
export function cmsLocaleSql(langExpr: string): string {
  return `(CASE ${langExpr} WHEN 'ru' THEN 'ru' WHEN 'me' THEN 'sr-Latn-ME' WHEN 'sr-Latn-ME' THEN 'sr-Latn-ME' ELSE 'en' END)`;
}

/** The column of the same document in the given language, or the linked row's value when that language has none. */
export function localizedColumnSql(table: string, column: string, alias: string, langExpr: string): string {
  return `COALESCE((
    SELECT x.${column} FROM public.${table} x
    WHERE x.document_id = ${alias}.document_id AND x.locale = ${cmsLocaleSql(langExpr)}
      AND nullif(trim(x.${column}), '') IS NOT NULL
    ORDER BY (x.published_at IS NULL), x.id LIMIT 1
  ), ${alias}.${column})`;
}

/** The site language from a query value: en / ru / me, or null when missing or unknown. */
export function siteLangOf(value: unknown): "en" | "ru" | "me" | null {
  const v = String(Array.isArray(value) ? value[0] ?? "" : value ?? "").trim().toLowerCase();
  return v === "en" || v === "ru" || v === "me" ? v : null;
}
