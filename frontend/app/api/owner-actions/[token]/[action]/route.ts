import { NextRequest, NextResponse } from "next/server";
import { sameOriginRequest } from "@/lib/adminSession";
import { authorizeOwnerBookingAction } from "@/lib/auth/ownerBookingAccess";
import { resend, BOOKING_FROM, BOOKING_TO } from "@/app/lib/email";
import { assertResendSent } from "@/lib/auth/resendSendResult";
import { bookingTimeZone, formatBookingDateTime } from "@/lib/bookingTime";
import { bookingApprovedCustomerEmail, bookingDeclinedCustomerEmail } from "@/app/lib/emailTemplates";

type RouteCtx = {
  params: Promise<{
    token: string;
    action: string;
  }>;
};

type CustomerDecisionEmailPayload = {
  customerEmail: string;
  customerName: string;
  boatTitle: string;
  publicToken: string;
  slotStartUtc: string | null;
  slotEndUtc: string | null;
  ownerAmount?: number | string | null;
  marketplaceFeeAmount?: number | string | null;
  customerTotalAmount?: number | string | null;
  currency?: string | null;
  paymentDueAt?: string | null;
  // Language the guest booked in; null for requests created before it was stored.
  guestLocale?: "en" | "ru" | "me" | null;
};

function guestLocaleOf(value: string | null): "en" | "ru" | "me" | null {
  return value === "en" || value === "ru" || value === "me" ? value : null;
}

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

function getNumberLike(value: unknown): number | string | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length && Number.isFinite(Number(value))) return value.trim();
  return null;
}

function findString(value: unknown, keys: string[]): string | null {
  if (!isRecord(value)) return null;

  for (const key of keys) {
    const direct = getString(value[key]);
    if (direct) return direct;
  }

  for (const nested of Object.values(value)) {
    if (isRecord(nested)) {
      const found = findString(nested, keys);
      if (found) return found;
    }
  }

  return null;
}

function findNumberLike(value: unknown, keys: string[]): number | string | null {
  if (!isRecord(value)) return null;

  for (const key of keys) {
    const direct = getNumberLike(value[key]);
    if (direct !== null) return direct;
  }

  for (const nested of Object.values(value)) {
    if (isRecord(nested)) {
      const found = findNumberLike(nested, keys);
      if (found !== null) return found;
    }
  }

  return null;
}

function extractCustomerDecisionEmailPayload(
  result: unknown,
  publicToken: string
): CustomerDecisionEmailPayload | null {
  const customerEmail = findString(result, ["customer_email", "clientEmail", "email"]);
  const customerName = findString(result, ["customer_name", "clientName", "full_name", "name"]);
  const boatTitle = findString(result, ["boat_title", "boatTitle", "title"]);

  if (!customerEmail || !customerName || !boatTitle) return null;

  return {
    customerEmail,
    customerName,
    boatTitle,
    publicToken,
    slotStartUtc: findString(result, ["slot_start_utc", "start_datetime", "start"]),
    slotEndUtc: findString(result, ["slot_end_utc", "end_datetime", "end"]),
    ownerAmount: findNumberLike(result, ["owner_amount", "ownerAmount"]),
    marketplaceFeeAmount: findNumberLike(result, ["marketplace_fee_amount", "marketplaceFeeAmount"]),
    customerTotalAmount: findNumberLike(result, ["customer_total_amount", "customerTotalAmount"]),
    currency: findString(result, ["currency"]),
    paymentDueAt: findString(result, ["payment_due_at"]),
    guestLocale: guestLocaleOf(findString(result, ["guest_locale"])),
  };
}

async function loadCustomerDecisionPayload(
  base: string,
  publicToken: string,
  apiToken: string
): Promise<CustomerDecisionEmailPayload | null> {
  if (!apiToken) return null;

  const qs = new URLSearchParams();
  qs.set("filters[public_token][$eq]", publicToken);
  qs.set("pagination[pageSize]", "1");
  qs.append("fields[0]", "full_name");
  qs.append("fields[1]", "email");
  qs.append("fields[2]", "start_datetime");
  qs.append("fields[3]", "end_datetime");
  qs.append("fields[4]", "public_token");
  qs.append("fields[5]", "owner_amount");
  qs.append("fields[6]", "marketplace_fee_amount");
  qs.append("fields[7]", "customer_total_amount");
  qs.append("fields[8]", "currency");
  qs.append("fields[9]", "guest_locale");
  qs.append("fields[10]", "payment_due_at");
  qs.append("populate[boat][fields][0]", "title");
  qs.append("populate[boat][fields][1]", "name");
  qs.append("populate[boat][fields][2]", "slug");

  const res = await fetch(`${String(base).replace(/\/+$/, "")}/api/booking-requests?${qs.toString()}`, {
    method: "GET",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiToken}`,
    },
  });

  if (!res.ok) return null;

  const parsed: unknown = await res.json();
  if (!isRecord(parsed) || !Array.isArray(parsed.data) || parsed.data.length === 0) return null;

  const first = parsed.data[0];
  if (!isRecord(first)) return null;

  const customerEmail = findString(first, ["email"]);
  const customerName = findString(first, ["full_name", "customer_name", "name"]);
  const boatTitle =
    findString(first.boat, ["title", "name", "slug"]) ||
    findString(first, ["boat_title", "boatTitle", "title", "name", "slug"]);

  if (!customerEmail || !customerName || !boatTitle) return null;

  return {
    customerEmail,
    customerName,
    boatTitle,
    publicToken: findString(first, ["public_token"]) || publicToken,
    slotStartUtc: findString(first, ["start_datetime", "slot_start_utc", "start"]),
    slotEndUtc: findString(first, ["end_datetime", "slot_end_utc", "end"]),
    ownerAmount: findNumberLike(first, ["owner_amount", "ownerAmount"]),
    marketplaceFeeAmount: findNumberLike(first, ["marketplace_fee_amount", "marketplaceFeeAmount"]),
    customerTotalAmount: findNumberLike(first, ["customer_total_amount", "customerTotalAmount"]),
    currency: findString(first, ["currency"]),
    paymentDueAt: findString(first, ["payment_due_at"]),
    guestLocale: guestLocaleOf(findString(first, ["guest_locale"])),
  };
}

async function sendCustomerDecisionEmail(
  action: string,
  payload: CustomerDecisionEmailPayload,
  locale: "en" | "ru" | "me",
  origin: string
): Promise<void> {
  if (!resend) return;

  const normalizedAction = String(action || "").trim().toLowerCase();
  const tz = bookingTimeZone();
  const common = {
    locale,
    boatTitle: payload.boatTitle,
    customerName: payload.customerName,
    publicToken: payload.publicToken,
    start: formatBookingDateTime(payload.slotStartUtc, locale, tz),
    end: formatBookingDateTime(payload.slotEndUtc, locale, tz),
    supportEmail: BOOKING_TO,
    supportNote: locale === "ru"
      ? "Если у вас есть вопросы, ответьте на это письмо или свяжитесь с поддержкой Sharmar."
      : locale === "me"
        ? "Ako imate pitanja, odgovorite na ovaj email ili kontaktirajte Sharmar podršku."
        : "If you have questions, reply to this email or contact Sharmar support.",
    ownerAmount: payload.ownerAmount,
    marketplaceFeeAmount: payload.marketplaceFeeAmount,
    customerTotalAmount: payload.customerTotalAmount,
    currency: payload.currency,
  };

  let mail: { subject: string; text: string; html: string } | null = null;
  if (normalizedAction === "confirm") {
    // ADR-0003 §4.2: approval is not a confirmation; the guest gets the payment link and deadline.
    const paymentDeadline = formatBookingDateTime(payload.paymentDueAt ?? null, locale, tz);
    if (!paymentDeadline) throw new Error("payment_due_at_missing");
    mail = bookingApprovedCustomerEmail({
      ...common,
      paymentUrl: `${origin}/${locale}/payments/${encodeURIComponent(payload.publicToken)}`,
      paymentDeadline,
    });
  } else if (normalizedAction === "decline") {
    mail = bookingDeclinedCustomerEmail({ ...common, browseUrl: `${origin}/${locale}/boats` });
  }
  if (!mail) return;

  assertResendSent(await resend.emails.send({
    from: BOOKING_FROM,
    to: payload.customerEmail,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  }));
}

function getActionPath(action: string, token: string): string | null {
  const a = String(action || "").trim().toLowerCase();
  const cleanToken = encodeURIComponent(token);

  // ADR-0003 §4.2: in request mode the owner approves or declines before any payment.
  if (a === "confirm") return `/api/request/${cleanToken}/approve`;
  if (a === "decline") return `/api/request/${cleanToken}/decline`;
  if (a === "refund") return "owner-refund";

  return null;
}

export async function POST(req: NextRequest, ctx: RouteCtx) {
  // Block cross-site form submissions (CSRF).
  if (!sameOriginRequest(req)) {
    return json(403, { ok: false, error: "csrf_check_failed" });
  }

  const { token, action } = await ctx.params;

  const rawToken = String(token || "").trim();
  if (!rawToken) {
    return json(400, { ok: false, error: "missing_token" });
  }

  if (!getActionPath(action, rawToken)) {
    return json(400, { ok: false, error: "invalid_action" });
  }

  // Only the boat owner (secret owner link, or logged-in owner of this boat) may act.
  const cleanToken = await authorizeOwnerBookingAction(req, rawToken);
  if (!cleanToken) {
    return json(403, { ok: false, error: "owner_access_denied" });
  }

  const mapped = getActionPath(action, cleanToken);
  if (!mapped) {
    return json(400, { ok: false, error: "invalid_action" });
  }

  if (mapped === "owner-refund") {
    return json(409, {
      ok: false,
      code: "external_refund_only",
      error: "external_refund_only",
    });
  }

  const base =
    process.env.STRAPI_URL ||
    process.env.NEXT_PUBLIC_STRAPI_URL ||
    "https://api.sharmar.me";

  const ownerSecret = String(process.env.SHARMAR_OWNER_ACTION_TOKEN || "").trim();
  const apiToken = String(process.env.STRAPI_TOKEN || "").trim();

  if (!ownerSecret) {
    return json(500, { ok: false, error: "owner_action_unavailable" });
  }

  const url = `${String(base).replace(/\/+$/, "")}${mapped}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Owner-Action-Token": ownerSecret,
      },
      body: JSON.stringify({}),
    });

    const text = await res.text();

    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const upstreamError =
        isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === "string"
          ? parsed.error.message
          : isRecord(parsed) && typeof parsed.error === "string"
            ? parsed.error
            : null;
      return json(res.status, {
        ok: false,
        error: "owner_action_failed",
        upstream_status: res.status,
        reason: upstreamError,
      });
    }

    let customerNotificationPayload = extractCustomerDecisionEmailPayload(parsed, cleanToken);

    if (!customerNotificationPayload) {
      try {
        customerNotificationPayload = await loadCustomerDecisionPayload(base, cleanToken, apiToken);
      } catch (e) {
        console.warn("CUSTOMER_DECISION_PAYLOAD_LOAD_FAILED", e);
      }
    }

    const normalizedAction = String(action || "").trim().toLowerCase();

    const idempotentReplay = isRecord(parsed) && parsed.idempotent === true;
    if ((normalizedAction === "confirm" || normalizedAction === "decline") && customerNotificationPayload && !idempotentReplay) {
      try {
        // The guest reads this email, so it follows the guest's language, not the owner's page.
        const guestLocale = customerNotificationPayload.guestLocale ?? "en";
        await sendCustomerDecisionEmail(normalizedAction, customerNotificationPayload, guestLocale, new URL(req.url).origin);
      } catch (e) {
        console.warn("CUSTOMER_DECISION_EMAIL_SEND_FAILED", e);
      }
    }

    const status =
      isRecord(parsed) && typeof parsed.status === "string"
        ? parsed.status
        : isRecord(parsed) && isRecord(parsed.booking_request) && typeof parsed.booking_request.status === "string"
          ? parsed.booking_request.status
          : null;

    // Calendar sync (26.12.2026): a link of the boat could not be read before the decision — the owner is warned.
    const calendarWarning = isRecord(parsed) && parsed.calendar_warning === "calendar_not_refreshed" ? "calendar_not_refreshed" : null;

    return json(200, {
      ok: true,
      action: normalizedAction,
      status,
      ...(calendarWarning ? { calendar_warning: calendarWarning } : {}),
    });
  } catch (err) {
    console.error("OWNER_ACTION_PROXY_ERROR", err);
    return json(500, {
      ok: false,
      error: "owner_action_proxy_error",
    });
  }
}
