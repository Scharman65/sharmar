import assert from "node:assert/strict";
import test from "node:test";

import { publishBlockerText } from "./adminPublishBlockers";

const titles = (id: string) => (id === "r1" ? "Петровац" : null);

test("publication blockers read as plain sentences", () => {
  assert.equal(publishBlockerText("boat_media_required", "ru", titles), "У лодки нет фотографий.");
  assert.equal(publishBlockerText("route_media_required:r1", "ru", titles), "У маршрута «Петровац» нет фото.");
  assert.equal(publishBlockerText("route_media_required:r9", "en", titles), "Route “r9” has no photo.");
  assert.equal(
    publishBlockerText("boat_translation_needed:en,sr-Latn-ME", "ru", titles),
    "Лодка не переведена: EN, ME. Откройте «Переводы» и переведите заново."
  );
  assert.equal(publishBlockerText("route_translation_needed:r1:en", "me", titles), "Ruta „Петровац” nije prevedena: EN.");
  assert.equal(publishBlockerText("something_new", "ru", titles), "something_new");
});
