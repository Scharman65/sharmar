// AI translation of a boat and its routes (stage A, 23.12.2026). The same prompt, rules and JSON schema as the
// admin "Translations" page (frontend/app/api/admin/translations/preview), moved to the CMS so translations can
// run by themselves after an owner submits a boat for review.

export type TranslationLocale = "en" | "ru" | "sr-Latn-ME";
type JsonObject = Record<string, unknown>;

export type BoatSource = {
  documentId: string;
  fieldsForTranslation: { title: string; description: string };
  fieldsToPreserve: JsonObject;
};

export type RouteSource = {
  documentId: string;
  fieldsForTranslation: {
    title: string;
    short_description: string | null;
    full_description: string | null;
    included_services: string | null;
    meeting_point: string | null;
  };
  fieldsToPreserve: JsonObject;
};

export type TranslationSource = {
  sourceLocale: TranslationLocale;
  targetLocales: TranslationLocale[];
  boat: BoatSource;
  experiences: RouteSource[];
};

export type AiPreview = {
  model: string;
  sourceLocale: TranslationLocale;
  targetLocales: TranslationLocale[];
  boat: JsonObject;
  experiences: JsonObject[];
};

export const DEFAULT_TRANSLATION_MODEL = "gpt-4.1-mini";
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nullableString() {
  return { anyOf: [{ type: "string" }, { type: "null" }] };
}

function routeTranslationSchema() {
  return {
    type: "object",
    additionalProperties: false,
    required: ["title", "short_description", "full_description", "included_services", "meeting_point"],
    properties: {
      title: { type: "string" },
      short_description: nullableString(),
      full_description: nullableString(),
      included_services: nullableString(),
      meeting_point: nullableString(),
    },
  };
}

function perLocale(targetLocales: TranslationLocale[], schema: JsonObject): JsonObject {
  return Object.fromEntries(targetLocales.map((locale) => [locale, schema]));
}

export function translationSchema(targetLocales: TranslationLocale[]) {
  const boatSchema = {
    type: "object",
    additionalProperties: false,
    required: ["title", "description"],
    properties: { title: { type: "string" }, description: { type: "string" } },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["boat", "experiences"],
    properties: {
      boat: {
        type: "object",
        additionalProperties: false,
        required: ["sourceDocumentId", "translations"],
        properties: {
          sourceDocumentId: nullableString(),
          translations: {
            type: "object",
            additionalProperties: false,
            required: targetLocales,
            properties: perLocale(targetLocales, boatSchema),
          },
        },
      },
      experiences: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["sourceDocumentId", "translations"],
          properties: {
            sourceDocumentId: nullableString(),
            translations: {
              type: "object",
              additionalProperties: false,
              required: targetLocales,
              properties: perLocale(targetLocales, routeTranslationSchema()),
            },
          },
        },
      },
    },
  };
}

export function translationPrompt(source: TranslationSource): string {
  return [
    "Translate this yacht marketplace listing.",
    "",
    "Rules:",
    "- Translate only text fields.",
    "- Do not change prices, currency, duration, year, capacity, numeric ids, documentId, media, owner relation, route relation, or publish status.",
    "- Do not invent services, guarantees, documents, insurance, availability, safety claims, or extra route details.",
    "- Preserve null and empty source fields as null.",
    "- Do not invent missing included services, meeting point, or full description.",
    "- Keep boat names, marina names, city names, place names, brand names, and model names unchanged unless there is a clear generic descriptive part.",
    "- Write place names in the script of the target language: Latin for English and Montenegrin (Budva, Sveti Stefan, Petrovac), Cyrillic for Russian (Будва, Свети-Стефан, Петровац).",
    "- Preserve brand/model names like Tiara Yachts and Beneteau.",
    "- English should be natural marketplace and tourism English.",
    "- Russian should be natural, friendly Russian for tourists.",
    "- Montenegrin must be natural Montenegrin Latin for a tourism marketplace, not Serbian Cyrillic and not overly bookish.",
    "- For Montenegrin, prefer natural terms like \"kruzer\" or \"brod za krstarenje\" over awkward \"krstaš\" where appropriate.",
    "- For Montenegrin, prefer \"Instagram lokacije\" or \"mjesta idealna za fotografije\" over awkward literal phrasing if context allows.",
    "",
    `Source locale: ${source.sourceLocale}`,
    `Target locales: ${source.targetLocales.join(", ")}`,
    "",
    "Source JSON:",
    JSON.stringify({
      boat: source.boat,
      experiences: source.experiences,
    }),
  ].join("\n");
}

function outputText(json: unknown): string | null {
  if (!isRecord(json)) return null;
  if (typeof json.output_text === "string" && json.output_text.trim()) return json.output_text;
  if (!Array.isArray(json.output)) return null;
  for (const item of json.output) {
    if (!isRecord(item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (isRecord(content) && typeof content.text === "string" && content.text.trim()) return content.text;
    }
  }
  return null;
}

function hasStrings(value: unknown, fields: string[]): boolean {
  return isRecord(value) && fields.every((field) => typeof value[field] === "string");
}

function validRoute(value: unknown): boolean {
  if (!isRecord(value) || typeof value.title !== "string") return false;
  return ["short_description", "full_description", "included_services", "meeting_point"].every(
    (field) => value[field] === null || typeof value[field] === "string"
  );
}

export function validateTranslation(value: unknown, source: TranslationSource): value is { boat: JsonObject; experiences: JsonObject[] } {
  if (!isRecord(value) || !isRecord(value.boat) || !isRecord(value.boat.translations) || !Array.isArray(value.experiences)) return false;
  if (value.boat.sourceDocumentId !== source.boat.documentId) return false;
  for (const locale of source.targetLocales) {
    if (!hasStrings((value.boat.translations as JsonObject)[locale], ["title", "description"])) return false;
  }
  if (value.experiences.length !== source.experiences.length) return false;
  for (let i = 0; i < source.experiences.length; i += 1) {
    const item = value.experiences[i];
    if (!isRecord(item) || !isRecord(item.translations)) return false;
    if (item.sourceDocumentId !== source.experiences[i].documentId) return false;
    for (const locale of source.targetLocales) {
      if (!validRoute((item.translations as JsonObject)[locale])) return false;
    }
  }
  return true;
}

export type AiResult =
  | { ok: true; aiPreview: AiPreview }
  | { ok: false; code: "openai_request_failed" | "openai_timeout" | "ai_translation_invalid_response"; status?: number };

export async function requestAiTranslation(params: {
  source: TranslationSource;
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<AiResult> {
  const model = params.model || DEFAULT_TRANSLATION_MODEL;
  const fetchImpl = params.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 90_000);
  let response: Response;
  try {
    response = await fetchImpl(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${params.apiKey}`, "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        instructions:
          "You are a precise translator for a yacht marketplace in Montenegro. Return only valid JSON matching the provided schema. Never add facts or modify preserved values.",
        input: translationPrompt(params.source),
        text: {
          format: {
            type: "json_schema",
            name: "boat_translation",
            strict: true,
            schema: translationSchema(params.source.targetLocales),
          },
        },
      }),
    });
  } catch (error) {
    return { ok: false, code: (error as { name?: string })?.name === "AbortError" ? "openai_timeout" : "openai_request_failed" };
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) return { ok: false, code: "openai_request_failed", status: response.status };

  const json: unknown = await response.json().catch(() => null);
  let parsed: unknown = null;
  try {
    const text = outputText(json);
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!validateTranslation(parsed, params.source)) return { ok: false, code: "ai_translation_invalid_response" };

  return {
    ok: true,
    aiPreview: {
      model,
      sourceLocale: params.source.sourceLocale,
      targetLocales: params.source.targetLocales,
      boat: parsed.boat,
      experiences: parsed.experiences,
    },
  };
}
