import test from "node:test";
import assert from "node:assert/strict";
import { ownerErrorText } from "./ownerErrorText.ts";

test("owner errors are shown in the owner's language", () => {
  assert.equal(ownerErrorText("ru", "maxGuests is invalid"), "Число гостей указано неверно.");
  assert.equal(ownerErrorText("me", "Maximum 3 experiences per boat"), "Brod može imati najviše 3 rute.");
  assert.equal(ownerErrorText("ru", "rentPriceHour is out of range"), "Проверьте поле «цена за час».");
  assert.equal(ownerErrorText("en", "home_marina_not_found"), "Choose a marina from the list.");
});

test("unknown codes become a plain sentence that keeps the code for support", () => {
  assert.match(ownerErrorText("ru", "Strapi create failed"), /^Не удалось сохранить\. .*\(Strapi create failed\)\.$/);
  assert.match(ownerErrorText("en", ""), /^Could not save\./);
});

test("a sentence already in the owner's language is kept", () => {
  assert.equal(ownerErrorText("ru", "Лодка уже на проверке"), "Лодка уже на проверке");
});
