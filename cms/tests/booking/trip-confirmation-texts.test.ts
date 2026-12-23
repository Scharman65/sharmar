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
  peopleCount: 4, ownerAmount: 400, feeAmount: 50, currency: "EUR",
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
