import assert from "node:assert/strict";
import test from "node:test";

import { ownerContactLang, ownerWhatsAppConfirmLink, whatsappDigits } from "./adminOwnerWhatsApp";

test("WhatsApp digits need an international number", () => {
  assert.equal(whatsappDigits("+382 67 123 456"), "38267123456");
  assert.equal(whatsappDigits("00382 67 123 456"), "38267123456");
  assert.equal(whatsappDigits("067 123 456"), null);
  assert.equal(whatsappDigits(""), null);
  assert.equal(whatsappDigits(null), null);
  assert.equal(whatsappDigits("+12"), null);
});

test("owner language picks the message text", () => {
  assert.equal(ownerContactLang("ru"), "ru");
  assert.equal(ownerContactLang("me"), "me");
  assert.equal(ownerContactLang("sr-Latn-ME"), "me");
  assert.equal(ownerContactLang("en"), "en");
  assert.equal(ownerContactLang(undefined), "en");
});

test("confirm link opens WhatsApp with a ready text in the owner's language", () => {
  const ru = ownerWhatsAppConfirmLink("+382 67 123 456", "ru");
  assert.ok(ru?.startsWith("https://wa.me/38267123456?text="));
  assert.ok(decodeURIComponent(ru!.split("text=")[1]).startsWith("Здравствуйте! Это администратор Sharmar."));
  const me = ownerWhatsAppConfirmLink("+38267123456", "me");
  assert.ok(decodeURIComponent(me!.split("text=")[1]).startsWith("Zdravo!"));
  assert.equal(ownerWhatsAppConfirmLink("067123456", "ru"), null);
});
