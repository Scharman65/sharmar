import assert from "node:assert/strict";
import test from "node:test";

import { runErrorText, statusLine, translationProblemLines, warningLines, type TranslationJob } from "./adminAutoTranslation";

const when = (iso: string | null) => (iso ? "23.12 22:10" : "—");
const job = (patch: Partial<TranslationJob>): TranslationJob => ({
  boatDocumentId: "doc1234567890",
  sourceLocale: "ru",
  status: "done",
  lastError: null,
  warnings: [],
  requestedBy: "auto",
  model: "gpt-4.1-mini",
  attempts: 0,
  translatedAt: "2026-12-23T21:10:00Z",
  running: false,
  ...patch,
});

test("translation status reads as one plain sentence", () => {
  assert.equal(statusLine(null, false, "ru", when), "Автоперевод выключен на сервере.");
  assert.match(statusLine(null, true, "ru", when), /начнётся сам/);
  assert.equal(
    statusLine(job({}), true, "ru", when),
    "Переведено ИИ из RU · 23.12 22:10. Проверьте тексты перед публикацией."
  );
  assert.match(statusLine(job({ requestedBy: "admin", sourceLocale: "sr-Latn-ME" }), true, "en", when), /from ME .* requested by admin/);
  assert.equal(statusLine(job({ running: true }), true, "me", when), "Prevodi se…");
  assert.match(statusLine(job({ status: "failed", lastError: "openai_timeout", attempts: 2 }), true, "ru", when), /openai_timeout.*попыток: 2/);
  assert.match(statusLine(job({ status: "needs_source", sourceLocale: null }), true, "ru", when), /Выберите язык/);
});

test("warnings name the route", () => {
  const lines = warningLines(
    job({ status: "needs_review", warnings: ["boat_translation_needed:en", "route_source_missing:r1", "route_translation_needed:r1:sr-Latn-ME"] }),
    "ru",
    (id) => (id === "r1" ? "Петровац" : null)
  );
  assert.deepEqual(lines, [
    "Лодка не переведена: EN. Откройте «Переводы» и переведите заново.",
    "У маршрута «Петровац» нет текста на исходном языке — его не переводили.",
    "Маршрут «Петровац» не переведён: ME.",
  ]);
  assert.equal(runErrorText("translation_busy", "ru"), "Перевод уже идёт, подождите минуту.");
});

test("only failed or untranslated jobs become card blockers", () => {
  const title = () => null;
  assert.deepEqual(translationProblemLines(null, "ru", title), []);
  assert.deepEqual(translationProblemLines(job({}), "ru", title), []);
  assert.deepEqual(translationProblemLines(job({ status: "needs_source", sourceLocale: null }), "ru", title), []);
  assert.equal(translationProblemLines(job({ status: "failed", lastError: "openai_timeout", attempts: 3 }), "ru", title).length, 1);
  assert.deepEqual(translationProblemLines(job({ status: "needs_review", warnings: ["boat_translation_needed:en"] }), "en", title), [
    "The boat is not translated: EN. Open Translations and translate again.",
  ]);
});
