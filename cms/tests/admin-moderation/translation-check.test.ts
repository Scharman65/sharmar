import assert from "node:assert/strict";
import test from "node:test";

import { untranslatedLocales } from "../../src/api/admin-moderation/services/translation-check";

const boat = (ru: object, en: object, me: object) => [
  { locale: "ru", ...ru },
  { locale: "en", ...en },
  { locale: "sr-Latn-ME", ...me },
];

test("properly translated boat passes", () => {
  const rows = boat(
    { title: "Beneteau Swift Trawler 44", description: "Просторная моторная яхта для семейных прогулок." },
    { title: "Beneteau Swift Trawler 44", description: "A spacious motor yacht for family trips along the coast." },
    { title: "Beneteau Swift Trawler 44", description: "Prostrana motorna jahta za porodične izlete duž obale." }
  );
  assert.deepEqual(untranslatedLocales(rows, ["title"], ["description"]), []);
});

test("Cyrillic left in EN or ME blocks (staging case: Oceanis EN description, routes with Russian titles)", () => {
  const rows = boat(
    { title: "Будва", description: "Прогулка к Будве." },
    { title: "Будва", description: "Trip to Budva." },
    { title: "Budva", description: "Izlet do Budve, опис." }
  );
  assert.deepEqual(untranslatedLocales(rows, ["title"], ["description"]), ["en", "sr-Latn-ME"]);
});

test("RU description written in English is untranslated; Latin brand title in RU is fine", () => {
  const rows = boat(
    { title: "Tiara Yachts 38", description: "Great boat for sunset cruises around Sveti Stefan." },
    { title: "Tiara Yachts 38", description: "Great boat for sunset cruises around Sveti Stefan." },
    { title: "Tiara Yachts 38", description: "Odličan brod za krstarenja na zalasku sunca oko Svetog Stefana." }
  );
  assert.deepEqual(untranslatedLocales(rows, ["title"], ["description"]), ["ru"]);
});

test("ME identical to EN is untranslated; short identical text is allowed", () => {
  const long = "Comfortable sailing yacht with a spacious cockpit and two cabins.";
  assert.deepEqual(
    untranslatedLocales(boat({ title: "Яхта", description: "Удобная парусная яхта." }, { title: "Yacht", description: long }, { title: "Jahta", description: long }), ["title"], ["description"]),
    ["sr-Latn-ME"]
  );
  assert.deepEqual(
    untranslatedLocales(boat({ title: "Яхта", description: "" }, { title: "Yacht", description: "Wi-Fi" }, { title: "Jahta", description: "Wi-Fi" }), ["title"], ["description"]),
    []
  );
});

test("missing locales and empty fields do not throw", () => {
  assert.deepEqual(untranslatedLocales([{ locale: "ru", title: "Лодка", description: null }], ["title"], ["description"]), []);
  assert.deepEqual(untranslatedLocales([], ["title"], ["description"]), []);
});
