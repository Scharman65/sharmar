import { createHash, timingSafeEqual } from "node:crypto";
import { resend, BOOKING_FROM, BOOKING_TO } from "@/app/lib/email";
import { assertResendSent } from "@/lib/auth/resendSendResult";
import { bookingTimeZone, formatBookingDateTime } from "@/lib/bookingTime";
import { bookingCustomerRequestEmail } from "@/app/lib/emailTemplates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_NOTIFY_BODY_BYTES = 16 * 1024;

type JsonRecord = Record<string, unknown>;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Sharmar-Route": "internal_payment_paid_notify_v1",
    },
  });
}

function isRecord(v: unknown): v is JsonRecord {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function getStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function getNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function getNumberLike(v: unknown): number | string | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim().length && Number.isFinite(Number(v))) return v.trim();
  return null;
}

function unwrapData(jsonValue: unknown): unknown[] {
  if (!isRecord(jsonValue)) return [];
  const data = jsonValue.data;
  return Array.isArray(data) ? data : [];
}

async function strapiFetch(path: string, init?: RequestInit): Promise<unknown> {
  const base = process.env.STRAPI_URL ?? process.env.NEXT_PUBLIC_STRAPI_URL ?? "http://localhost:1337";
  const apiToken = process.env.STRAPI_TOKEN ?? "";

  const url = new URL(path, base);
  const headers: Record<string, string> = {
    ...(init?.headers ? (init.headers as Record<string, string>) : {}),
    "content-type": "application/json",
  };

  if (apiToken) headers.authorization = `Bearer ${apiToken}`;

  const res = await fetch(url.toString(), { ...init, headers, cache: "no-store" });
  const text = await res.text();

  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!res.ok) {
    const msg = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
    throw new Error(`Strapi ${init?.method ?? "GET"} failed: ${res.status} ${res.statusText} ${msg}`);
  }

  return parsed;
}

async function loadBookingRequest(bookingRequestId: number): Promise<JsonRecord | null> {
  const qs = new URLSearchParams();
  qs.set("filters[id][$eq]", String(bookingRequestId));
  qs.append("fields[0]", "public_token");
  qs.append("fields[1]", "full_name");
  qs.append("fields[2]", "phone");
  qs.append("fields[3]", "email");
  qs.append("fields[4]", "start_datetime");
  qs.append("fields[5]", "end_datetime");
  qs.append("fields[6]", "people_count");
  qs.append("fields[7]", "need_skipper");
  qs.append("fields[8]", "notes");
  qs.append("fields[9]", "owner_amount");
  qs.append("fields[10]", "marketplace_fee_amount");
  qs.append("fields[11]", "customer_total_amount");
  qs.append("fields[12]", "currency");
  qs.set("populate[boat][fields][0]", "title");
  qs.set("populate[boat][fields][1]", "slug");
  qs.set("pagination[pageSize]", "1");

  const result = await strapiFetch(`/api/booking-requests?${qs.toString()}`);
  const rows = unwrapData(result);
  const first = rows[0];

  return isRecord(first) ? first : null;
}

function getBoatFromBookingRequest(br: JsonRecord): JsonRecord | null {
  const direct = br.boat;
  if (isRecord(direct)) return direct;

  const attrs = br.attributes;
  if (isRecord(attrs) && isRecord(attrs.boat)) return attrs.boat;

  return null;
}

function getField(row: JsonRecord, key: string): unknown {
  if (key in row) return row[key];

  const attrs = row.attributes;
  if (isRecord(attrs) && key in attrs) return attrs[key];

  return undefined;
}

function supportNoteForLocale(locale: string): string {
  if (locale === "ru") {
    return "Ваш онлайн-платёж комиссии получен. Владелец проверит вашу заявку на бронирование.";
  }
  if (locale === "me") {
    return "Vaša online uplata naknade je primljena. Vlasnik će pregledati vaš zahtjev za rezervaciju.";
  }
  return "Your online booking fee payment has been received. The owner will review your reservation request.";
}

function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const expectedSecret = (process.env.SHARMAR_INTERNAL_NOTIFY_SECRET || "").trim();
  const gotSecret = (req.headers.get("x-sharmar-internal-secret") || "").trim();

  if (!expectedSecret || !gotSecret || !secretsMatch(gotSecret, expectedSecret)) {
    return json(401, { ok: false, error: "unauthorized" });
  }

  let body: unknown = null;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_NOTIFY_BODY_BYTES) {
      return json(413, { ok: false, error: "payload_too_large" });
    }
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }

  if (!isRecord(body)) {
    return json(400, { ok: false, error: "invalid_body" });
  }

  const bookingRequestId = getNum(body.booking_request_id);
  const locale = getStr(body.locale) || "en";

  if (!bookingRequestId) {
    return json(400, { ok: false, error: "invalid_booking_request_id" });
  }

  const result = {
    ok: true,
    booking_request_id: bookingRequestId,
    customer_email_sent: false,
    warnings: [] as string[],
  };

  if (process.env.NODE_ENV !== "production" && process.env.SHARMAR_EMAIL_MOCK === "true") {
    result.warnings.push("email_mock_enabled");
    return json(200, result);
  }

  if (!resend) {
    result.warnings.push("resend_not_configured");
    return json(200, result);
  }

  const br = await loadBookingRequest(bookingRequestId);

  if (!br) {
    return json(404, { ok: false, error: "booking_request_not_found", booking_request_id: bookingRequestId });
  }

  const boat = getBoatFromBookingRequest(br);

	  const publicToken = getStr(getField(br, "public_token"));
	  const customerName = getStr(getField(br, "full_name")) || "Customer";
	  const customerEmail = getStr(getField(br, "email"));
	  const start = getStr(getField(br, "start_datetime"));
	  const end = getStr(getField(br, "end_datetime"));
	  const ownerAmount = getNumberLike(getField(br, "owner_amount"));
	  const marketplaceFeeAmount = getNumberLike(getField(br, "marketplace_fee_amount"));
	  const customerTotalAmount = getNumberLike(getField(br, "customer_total_amount"));
	  const currency = getStr(getField(br, "currency")) || "EUR";

  const boatTitle =
    getStr(boat?.title) ||
    (isRecord(boat?.attributes) ? getStr(boat.attributes.title) : "") ||
    "Sharmar boat";

  if (customerEmail) {
    try {
      const mail = bookingCustomerRequestEmail({
        locale,
        boatTitle,
        customerName,
        start: formatBookingDateTime(start, locale, bookingTimeZone()),
	        end: formatBookingDateTime(end, locale, bookingTimeZone()),
	        publicToken,
	        supportEmail: BOOKING_TO,
	        supportNote: supportNoteForLocale(locale),
	        ownerAmount,
	        marketplaceFeeAmount,
	        customerTotalAmount,
	        currency,
	      });

      assertResendSent(await resend.emails.send({
        from: BOOKING_FROM,
        to: customerEmail,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }));

      result.customer_email_sent = true;
    } catch (e) {
      result.warnings.push(`customer_email_failed:${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    result.warnings.push("customer_email_missing");
  }

  return json(200, result);
}
