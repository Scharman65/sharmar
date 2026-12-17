import assert from "node:assert/strict";
import test from "node:test";

import {
  getSmsProvider,
  getWhatsAppProvider,
  maskContact,
  maskProviderMessageId,
  normalizeE164,
  notifyOwnerOfBookingRequest,
  ownerNotificationDeduplicationKey,
  renderShortOwnerMessage,
} from "./ownerNotifications.ts";

const baseRequest = {
  requestId: 123,
  publicToken: "token-123",
  locale: "en",
  boatTitle: "Bali 4.2",
  boatSlug: "bali-4-2",
  ownerUrl: "https://sharmar.me/en/owner/token-123",
  start: "2026-08-01T10:00:00.000Z",
  end: "2026-08-01T14:00:00.000Z",
  people: 2,
  skipper: false,
  ownerContact: {
    owner_email: "owner@example.test",
    owner_phone: "+38267111222",
    owner_whatsapp: "+38267111222",
  },
};

function deps(overrides = {}) {
  const claims = new Set<string>();
  const records: unknown[] = [];
  return {
    records,
    deps: {
      resend: {
        emails: {
          async send() {
            return { data: { id: "email_message_123456789" }, error: null };
          },
        },
      },
      bookingFrom: "Sharmar <no-reply@sharmar.me>",
      async claimDelivery(input: { deduplicationKey: string }) {
        if (claims.has(input.deduplicationKey)) return { claimed: false };
        claims.add(input.deduplicationKey);
        return { claimed: true };
      },
      async recordDelivery(input: unknown) {
        records.push(input);
      },
      env: {},
      ...overrides,
    },
  };
}

test("provider readiness detects configured and unconfigured channels", () => {
  assert.deepEqual(getWhatsAppProvider({}), {
    provider: "none",
    ready: false,
    skippedReason: "PROVIDER_NOT_CONFIGURED",
  });
  assert.deepEqual(getSmsProvider({}), {
    provider: "none",
    ready: false,
    skippedReason: "PROVIDER_NOT_CONFIGURED",
  });
  assert.equal(getWhatsAppProvider({
    TWILIO_ACCOUNT_SID: "sid",
    TWILIO_AUTH_TOKEN: "token",
    TWILIO_WHATSAPP_FROM: "+10000000000",
  }).ready, true);
  assert.equal(getSmsProvider({
    TWILIO_ACCOUNT_SID: "sid",
    TWILIO_AUTH_TOKEN: "token",
    TWILIO_SMS_FROM: "+10000000000",
  }).ready, true);
});

test("normalization and redaction are deterministic", () => {
  assert.equal(normalizeE164("+382 67 111 222"), "+38267111222");
  assert.equal(normalizeE164("067111222"), null);
  assert.equal(maskContact("owner@example.test"), "o***@example.test");
  assert.equal(maskContact("+38267111222"), "+38***22");
  assert.equal(maskProviderMessageId("SMabcdef123456"), "SMabcd***3456");
});

test("notification deduplication key is stable per request and channel", () => {
  assert.equal(
    ownerNotificationDeduplicationKey(1, "token", "email"),
    ownerNotificationDeduplicationKey(1, "token", "email")
  );
  assert.notEqual(
    ownerNotificationDeduplicationKey(1, "token", "email"),
    ownerNotificationDeduplicationKey(1, "token", "sms")
  );
});

test("unconfigured WhatsApp and SMS are skipped without blocking email", async () => {
  const d = deps();
  const results = await notifyOwnerOfBookingRequest(baseRequest, d.deps);
  assert.equal(results.length, 3);
  assert.equal(results.find((r) => r.channel === "email")?.accepted, true);
  assert.equal(results.find((r) => r.channel === "whatsapp")?.skippedReason, "PROVIDER_NOT_CONFIGURED");
  assert.equal(results.find((r) => r.channel === "sms")?.skippedReason, "PROVIDER_NOT_CONFIGURED");
  assert.equal(d.records.length, 3);
});

test("one channel failure does not cancel the remaining channels", async () => {
  const d = deps({
    resend: {
      emails: {
        async send() {
          throw new Error("resend_down");
        },
      },
    },
  });
  const results = await notifyOwnerOfBookingRequest(baseRequest, d.deps);
  assert.equal(results.find((r) => r.channel === "email")?.accepted, false);
  assert.equal(results.find((r) => r.channel === "whatsapp")?.skippedReason, "PROVIDER_NOT_CONFIGURED");
  assert.equal(results.find((r) => r.channel === "sms")?.skippedReason, "PROVIDER_NOT_CONFIGURED");
});

test("Resend error result is not counted as accepted", async () => {
  const d = deps({
    resend: {
      emails: {
        async send() {
          return { data: null, error: { name: "validation_error", message: "domain is not verified" } };
        },
      },
    },
  });
  const results = await notifyOwnerOfBookingRequest(baseRequest, d.deps);
  const email = results.find((r) => r.channel === "email");
  assert.equal(email?.attempted, true);
  assert.equal(email?.accepted, false);
  assert.equal(email?.errorCode, "resend_send_failed:validation_error");
});

test("accepted email keeps the (masked) Resend message id", async () => {
  const d = deps();
  const results = await notifyOwnerOfBookingRequest(baseRequest, d.deps);
  assert.equal(results.find((r) => r.channel === "email")?.providerMessageId, "email_***6789");
});

test("duplicate event does not resend notifications", async () => {
  let sendCount = 0;
  const d = deps({
    resend: {
      emails: {
        async send() {
          sendCount += 1;
          return { data: { id: "email_message_123456789" }, error: null };
        },
      },
    },
  });

  await notifyOwnerOfBookingRequest(baseRequest, d.deps);
  const second = await notifyOwnerOfBookingRequest(baseRequest, d.deps);

  assert.equal(sendCount, 1);
  assert.equal(second.every((r) => r.skippedReason === "DUPLICATE_NOTIFICATION"), true);
});

test("short owner messages include required request details", () => {
  const text = renderShortOwnerMessage({ ...baseRequest, locale: "me" });
  assert.match(text, /Bali 4\.2/);
  assert.match(text, /Gosti: 2/);
  assert.match(text, /Otvori: https:\/\/sharmar\.me/);
});

test("owner messages show local Podgorica time, not raw UTC", () => {
  const text = renderShortOwnerMessage(baseRequest);
  assert.match(text, /From: 1 August 2026 at 12:00 \(Europe\/Podgorica\)/);
  assert.match(text, /To: 1 August 2026 at 16:00 \(Europe\/Podgorica\)/);
  assert.doesNotMatch(text, /2026-08-01T10:00:00/);
});

test("owner request email contains no guest contacts before payment", async () => {
  const sent: Array<{ text?: string; subject?: string }> = [];
  const d = deps({
    resend: {
      emails: {
        async send(payload: { text?: string; subject?: string }) {
          sent.push(payload);
          return { data: { id: "email_message_123456789" }, error: null };
        },
      },
    },
  });
  const leaky = {
    ...baseRequest,
    clientName: "Guest Leak Name",
    clientPhone: "+38269999999",
    clientEmail: "guest-leak@example.test",
    notes: "call me +38269999999",
  } as unknown as typeof baseRequest;
  await notifyOwnerOfBookingRequest(leaky, d.deps);
  assert.equal(sent.length, 1);
  const text = String(sent[0].text);
  for (const secret of ["Guest Leak Name", "+38269999999", "guest-leak@example.test", "call me"]) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.match(text, /Guest contact details will be shared after the booking fee is paid\./);
  assert.match(text, /1 August 2026 at 12:00 \(Europe\/Podgorica\)/);
});

test("request-mode owner messages carry the response deadline in local time", () => {
  const text = renderShortOwnerMessage({ ...baseRequest, responseDueAt: "2026-07-30T18:00:00.000Z" });
  assert.match(text, /Please respond by: 30 July 2026 at 20:00 \(Europe\/Podgorica\)/);
  assert.doesNotMatch(renderShortOwnerMessage(baseRequest), /respond by/);
});
