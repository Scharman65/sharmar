// Pre-trip confirmation (D6): e-mail texts, the on/off switch and the Resend call. No database.
import assert from "node:assert/strict";
import test from "node:test";

import {
  guestRequestEmail,
  normalizeTripLang,
  ownerRequestEmail,
  tripWhen,
  type TripContext,
} from "../../src/api/booking-request/services/trip-confirmation-texts.ts";
import { resendSender, tripEmailConfigFromEnv, tripLinkToken } from "../../src/api/booking-request/services/trip-confirmation.ts";

const base: TripContext = {
  bookingRequestId: 7, reference: "SH-ABCDEF12", boatTitle: "Oceanis 46", locationName: "Budva",
  tripStart: new Date("2027-01-15T09:00:00Z"), tripEnd: new Date("2027-01-15T15:00:00Z"),
  peopleCount: 4, ownerAmount: 1400, feeAmount: 50, currency: "EUR",
  guestName: "Anna", guestEmail: "g@example.test", guestPhone: null, guestLang: "en",
  ownerName: null, ownerEmail: "o@example.test", ownerPhone: "+382", ownerWhatsapp: "+382", ownerLang: "en",
};

test("dates are shown in Montenegro time in each language", () => {
  assert.equal(tripWhen(base.tripStart, base.tripEnd, "en"), "Friday, 15 January 2027, 10:00–16:00 (Montenegro time)");
  assert.match(tripWhen(base.tripStart, base.tripEnd, "ru"), /^пятница, 15 января 2027 г\., 10:00–16:00 \(время Черногории\)$/);
  assert.match(tripWhen(base.tripStart, base.tripEnd, "me"), /15\. januar 2027\..*10:00–16:00 \(crnogorsko vrijeme\)$/);
});

test("languages: unknown values fall back to English", () => {
  assert.equal(normalizeTripLang("RU"), "ru");
  assert.equal(normalizeTripLang("sr-Latn-ME"), "me");
  assert.equal(normalizeTripLang("de"), "en");
  assert.equal(normalizeTripLang(null), "en");
});

test("all three languages produce complete e-mails", () => {
  for (const lang of ["en", "ru", "me"] as const) {
    const c = { ...base, ownerLang: lang, guestLang: lang };
    const o = ownerRequestEmail(c, "https://x/trip/t", 6);
    const g = guestRequestEmail(c, "https://x/trip/t");
    for (const m of [o, g]) {
      assert.ok(m && m.subject.includes("SH-ABCDEF12") && m.text.includes("https://x/trip/t"));
      assert.ok(!/undefined|null|NaN/.test(m.text), `${lang}: no empty values`);
    }
    assert.ok(g!.text.includes("50 EUR"));
    assert.ok(g!.text.includes("1 400 EUR"), "thousands are grouped like on the site");
    assert.ok(o!.text.includes("6"));
  }
  assert.equal(ownerRequestEmail({ ...base, ownerEmail: null }, "l", 6), null);
  assert.equal(guestRequestEmail({ ...base, guestEmail: null }, "l"), null);
});

test("the flow is off unless switched on and fully configured", () => {
  assert.equal(tripEmailConfigFromEnv({}).config, null);
  const partial = tripEmailConfigFromEnv({ TRIP_CONFIRMATION_ENABLED: "true", RESEND_API_KEY: "k" });
  assert.equal(partial.config, null);
  assert.deepEqual(partial.missing, ["TRIP_EMAIL_FROM", "PUBLIC_SITE_URL", "TRIP_ALERT_EMAIL_TO", "APP_KEYS"]);
  const http = tripEmailConfigFromEnv({
    TRIP_CONFIRMATION_ENABLED: "true", RESEND_API_KEY: "k", TRIP_EMAIL_FROM: "a@b", PUBLIC_SITE_URL: "http://x",
    TRIP_ALERT_EMAIL_TO: "c@d", APP_KEYS: "a,b",
  });
  assert.deepEqual(http.missing, ["PUBLIC_SITE_URL"], "links must be https");
  const ok = tripEmailConfigFromEnv({
    TRIP_CONFIRMATION_ENABLED: "true", RESEND_API_KEY: "k", BOOKING_NOTIFY_FROM: "a@b", SITE_URL: "https://x",
    BOOKING_NOTIFY_TO: "c@d", APP_KEYS: "first,second",
  });
  assert.equal(ok.config?.secret, "first");
});

test("links are stable per person and differ between owner and guest", () => {
  const a = tripLinkToken("s", "owner", 7);
  assert.equal(a, tripLinkToken("s", "owner", 7));
  assert.notEqual(a, tripLinkToken("s", "guest", 7));
  assert.notEqual(a, tripLinkToken("s2", "owner", 7));
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
});

test("Resend call: plain text, idempotency key, failure on non-2xx or network error", async () => {
  const calls: any[] = [];
  const fake = (status: number) => (async (url: any, init: any) => {
    calls.push({ url, init });
    return new Response("{}", { status });
  }) as typeof fetch;
  const msg = { to: "x@y", subject: "S", text: "T" };
  assert.equal(await resendSender("key", "Sharmar <n@s>", fake(200))(msg, "k1"), "sent");
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].init.headers["idempotency-key"], "k1");
  assert.deepEqual(JSON.parse(calls[0].init.body), { from: "Sharmar <n@s>", to: ["x@y"], subject: "S", text: "T" });
  assert.equal(await resendSender("key", "f", fake(422))(msg, "k2"), "failed");
  const broken = (async () => { throw new Error("network"); }) as typeof fetch;
  assert.equal(await resendSender("key", "f", broken)(msg, "k3"), "failed");
});

import {
  messengerDigits,
  ownerContactBlock,
  ownerNudgeText,
} from "../../src/api/booking-request/services/trip-confirmation-texts.ts";

test("phone numbers become WhatsApp / Viber digits; local Montenegrin numbers get 382", () => {
  assert.equal(messengerDigits("+382 67 123 456"), "38267123456");
  assert.equal(messengerDigits("067/123-456"), "38267123456");
  assert.equal(messengerDigits("0038267123456"), "38267123456");
  assert.equal(messengerDigits("+7 (916) 123-45-67"), "79161234567");
  assert.equal(messengerDigits("12"), null);
  assert.equal(messengerDigits(null), null);
});

test("owner nudges are in the owner's language and carry no guest contacts", () => {
  const due = new Date("2027-01-14T15:00:00Z");
  for (const lang of ["en", "ru", "me"] as const) {
    const c = { ...base, ownerLang: lang, guestEmail: "guest@x.test", guestPhone: "+38269000000" };
    for (const kind of ["not_opened", "silence", "problem"] as const) {
      const t = ownerNudgeText(kind, c, { due, siteUrl: "https://sharmar.me" });
      assert.ok(t.includes("SH-ABCDEF12") && t.includes("Sharmar"));
      assert.doesNotMatch(t, /guest@x\.test|38269000000|undefined|null/);
    }
  }
  assert.match(ownerNudgeText("not_opened", { ...base, ownerLang: "ru" }, { due, siteUrl: "https://sharmar.me/" }),
    /ответьте до 14 января, 16:00 — .*https:\/\/sharmar\.me\/ru\/owner-dashboard$/);
});

test("admin contact block: WhatsApp and Viber links with the text, phone to call", () => {
  const c = { ...base, ownerPhone: "+382 67 111 222", ownerWhatsapp: "067 333 444" };
  const block = ownerContactBlock(c, "Hello & thanks?");
  assert.match(block, /WhatsApp: https:\/\/wa\.me\/38267333444\?text=Hello%20%26%20thanks%3F/);
  assert.match(block, /Viber: viber:\/\/chat\?number=%2B38267111222&draft=Hello%20%26%20thanks%3F/);
  assert.match(block, /Позвонить: \+382 67 111 222/);
  const none = ownerContactBlock({ ...base, ownerPhone: null, ownerWhatsapp: null }, "x");
  assert.match(none, /WhatsApp: номер владельца не указан/);
  assert.match(none, /Телефон владельца не указан — только email/);
});

import { readFileSync } from "node:fs";

test("opening the secret owner link records viewed_at once", () => {
  const src = readFileSync(new URL("../../src/api/booking-request/controllers/booking-request.ts", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("async resolveOwnerToken("), src.indexOf("async statusByToken("));
  assert.match(fn, /UPDATE public\.booking_requests SET viewed_at = \(now\(\) AT TIME ZONE 'UTC'\) WHERE id = \? AND viewed_at IS NULL/);
  assert.ok(fn.indexOf("viewed_at") > fn.indexOf("if (!row || !row.public_token)"), "only for a valid owner link");
});

import { pushNotification } from "../../src/api/booking-request/services/trip-confirmation-texts.ts";
import { isAllowedPushEndpoint, vapidFromEnv } from "../../src/api/booking-request/services/owner-push.ts";

test("push texts: three languages, short, no guest contacts, https links", () => {
  for (const lang of ["en", "ru", "me"] as const) {
    const c = { ...base, ownerLang: lang, guestName: "Secret Guest", guestEmail: "g@x.test", guestPhone: "+38269000000" };
    for (const kind of ["new_request", "trip", "guest_cancelled", "test"] as const) {
      const p = pushNotification(kind, lang, "https://sharmar.me/", c, { due: new Date("2027-01-14T15:00:00Z"), tripLinkUrl: "https://sharmar.me/ru/trip/t" });
      assert.ok(p.title.length > 3 && p.title.length <= 80, `${lang}/${kind} title`);
      assert.ok(p.body.length <= 200, `${lang}/${kind} body`);
      assert.match(p.url, /^https:\/\/sharmar\.me\//);
      assert.doesNotMatch(JSON.stringify(p), /Secret Guest|g@x\.test|38269000000|undefined|null/);
    }
  }
  const ru = pushNotification("new_request", "ru", "https://sharmar.me", { ...base, ownerLang: "ru" }, { due: new Date("2027-01-14T15:00:00Z") });
  assert.equal(ru.title, "Новая заявка — SH-ABCDEF12");
  assert.equal(ru.body, "Oceanis 46, 15 января, 10:00–16:00. Ответьте до 14 января, 16:00.");
  assert.equal(ru.url, "https://sharmar.me/ru/owner-dashboard");
});

test("push keys come only from the environment and are checked", () => {
  const pub = "B" + "x".repeat(86);
  const priv = "y".repeat(43);
  assert.equal(vapidFromEnv({}), null);
  assert.equal(vapidFromEnv({ VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv }), null, "subject required");
  assert.deepEqual(vapidFromEnv({ VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: "mailto:a@b.me" }), {
    publicKey: pub,
    privateKey: priv,
    subject: "mailto:a@b.me",
  });
  assert.equal(vapidFromEnv({ VAPID_PUBLIC_KEY: "short", VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: "mailto:a@b.me" }), null);
});

test("push endpoints: only the browsers' push services", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-db5p.notify.windows.com/w/?token=abc",
  ]) assert.ok(isAllowedPushEndpoint(ok), ok);
  for (const bad of ["https://localhost/x", "https://169.254.169.254/latest", "http://fcm.googleapis.com/x", "https://apple.com.evil.io/x", 42, null]) {
    assert.ok(!isAllowedPushEndpoint(bad), String(bad));
  }
});
