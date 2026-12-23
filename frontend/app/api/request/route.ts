import { NextResponse } from "next/server";
import { resend, BOOKING_FROM, BOOKING_TO } from "@/app/lib/email";
import { assertResendSent } from "@/lib/auth/resendSendResult";
import { bookingTimeZone, formatBookingDateTime } from "@/lib/bookingTime";
import { bookingAdminEmail, bookingCustomerRequestEmail } from "@/app/lib/emailTemplates";
import crypto from "node:crypto";
import { resolveBookingPricing } from "@/lib/serverBookingPricing";
import {
  hashProviderMessageId,
  notifyOwnerOfBookingRequest,
  type NotificationResult,
} from "@/app/lib/ownerNotifications";

type JsonObj = Record<string, unknown>;

type Payload = {
  boatSlug: string;
  boatTitle: string;
  name: string;
  phone: string;
  email?: string;
  dateFrom: string;
  dateTo: string;
  timeFrom?: string;
  timeTo?: string;
  peopleCount?: number;
  needSkipper?: boolean;
  message?: string;
  ownerAmount?: number | null;
  marketplaceFeeAmount?: number | null;
  customerTotalAmount?: number | null;
  currency?: string | null;
  publicToken?: string;
  holdPublicId?: string;
  guestLocale?: "en" | "ru" | "me";
  hp?: string;
  client_ts?: number;
  experienceId?: number;
  experienceDocumentId?: string;
};

function logBookingEvent(e: Record<string, unknown>): void {
  try {
    console.warn(JSON.stringify({ tag: "booking_request", ...e }));
  } catch {
    console.warn("booking_request", e);
  }
}

function isRecord(x: unknown): x is JsonObj {
  return typeof x === "object" && x !== null;
}

function getStr(x: unknown): string | null {
  return typeof x === "string" ? x : null;
}

function getBool(x: unknown): boolean | null {
  return typeof x === "boolean" ? x : null;
}

function getNum(x: unknown): number | null {
  return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function getOptionalNonNegativeAmount(
  body: JsonObj,
  key: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  const value = body[key];
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return { ok: false, error: `${key} must be a finite non-negative number` };
  }
  return { ok: true, value };
}

function isValidTime(v: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(v.trim());
}

function toUtcIsoFromLocal(date: string, time: string, tz: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!dm) return null;
  if (!isValidTime(time)) return null;

  const y = Number(dm[1]);
  const m = Number(dm[2]);
  const d = Number(dm[3]);
  const hh = Number(time.slice(0, 2));
  const mm = Number(time.slice(3, 5));

  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;

  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0, 0));

  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const parts = dtf.formatToParts(guess);
  const pick = (t: string) => parts.find((x) => x.type === t)?.value;

  const ly = Number(pick("year"));
  const lmo = Number(pick("month"));
  const ld = Number(pick("day"));
  const lh = Number(pick("hour"));
  const lmin = Number(pick("minute"));
  const lsec = Number(pick("second"));

  if (![ly, lmo, ld, lh, lmin, lsec].every((x) => Number.isFinite(x))) return null;

  const shownAsUtc = Date.UTC(ly, lmo - 1, ld, lh, lmin, lsec, 0);
  const offsetMs = shownAsUtc - guess.getTime();

  const desiredLocalAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const corrected = new Date(desiredLocalAsUtc - offsetMs);

  return corrected.toISOString();
}

function parsePayload(body: unknown): { ok: true; data: Payload } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: "Invalid JSON body" };

  const boatSlug = getStr(body.boatSlug);
  const boatTitle = getStr(body.boatTitle);
  const name = getStr(body.name);
  const phone = getStr(body.phone);
  const dateFrom = getStr(body.dateFrom);
  const dateTo = getStr(body.dateTo);
  const timeFrom = getStr(body.timeFrom);
  const timeTo = getStr(body.timeTo);

  if (!boatSlug || !boatTitle || !name || !phone || !dateFrom || !dateTo) {
    return { ok: false, error: "Missing required fields" };
  }

  if (timeFrom != null && !isValidTime(timeFrom)) return { ok: false, error: "Invalid timeFrom. Use HH:MM." };
  if (timeTo != null && !isValidTime(timeTo)) return { ok: false, error: "Invalid timeTo. Use HH:MM." };

  const rawEmail = getStr(body.email);
  const rawMessage = getStr(body.message);

  const email = rawEmail && rawEmail.trim().length ? rawEmail.trim() : undefined;
  const message = rawMessage && rawMessage.trim().length ? rawMessage.trim() : undefined;

  const peopleCount = getNum(body.peopleCount) ?? undefined;
  const needSkipper = getBool(body.needSkipper) ?? undefined;

  const ownerAmount = getOptionalNonNegativeAmount(body, "ownerAmount");
  if (!ownerAmount.ok) return { ok: false, error: ownerAmount.error };

  const marketplaceFeeAmount = getOptionalNonNegativeAmount(body, "marketplaceFeeAmount");
  if (!marketplaceFeeAmount.ok) return { ok: false, error: marketplaceFeeAmount.error };

  const customerTotalAmount = getOptionalNonNegativeAmount(body, "customerTotalAmount");
  if (!customerTotalAmount.ok) return { ok: false, error: customerTotalAmount.error };

  const rawCurrency = getStr(body.currency);
  const currency = rawCurrency && rawCurrency.trim().length <= 16 ? rawCurrency.trim() : null;

  // Client-supplied token is only used for retry de-duplication; it must look like a UUID.
  // It grants NO owner rights (owners get a separate secret token, see ownerToken below).
  const rawPublicToken = typeof body.publicToken === "string" ? body.publicToken.trim() : "";
  const publicToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawPublicToken)
    ? rawPublicToken.toLowerCase()
    : undefined;

  // ADR-0003: the slot hold this request is created from (verified and locked by the CMS).
  const rawHoldPublicId = typeof body.holdPublicId === "string" ? body.holdPublicId.trim() : "";
  const holdPublicId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawHoldPublicId)
    ? rawHoldPublicId.toLowerCase()
    : undefined;

  // The page language the guest booked in; their emails follow it.
  const rawGuestLocale = typeof body.guestLocale === "string" ? body.guestLocale.trim().toLowerCase() : "";
  const guestLocale = rawGuestLocale === "ru" || rawGuestLocale === "me" || rawGuestLocale === "en" ? rawGuestLocale : undefined;

  const hp = typeof body.hp === "string" ? body.hp : undefined;
  const client_ts = getNum(body.client_ts) ?? undefined;
  const experienceId = getNum(body.experienceId) ?? undefined;
  const rawExperienceDocumentId = getStr(body.experienceDocumentId);
  const experienceDocumentIdValue = rawExperienceDocumentId?.trim() ?? "";
  if (
    experienceDocumentIdValue &&
    !/^[A-Za-z0-9_-]{8,80}$/.test(experienceDocumentIdValue)
  ) {
    return { ok: false, error: "Invalid experienceDocumentId." };
  }
  const experienceDocumentId = experienceDocumentIdValue || undefined;

  if (
    experienceId !== undefined &&
    (!Number.isSafeInteger(experienceId) || experienceId <= 0)
  ) {
    return { ok: false, error: "Invalid experienceId." };
  }

  return {
    ok: true,
    data: {
      boatSlug,
      boatTitle,
      name: name.trim(),
      phone: phone.trim(),
      email,
      dateFrom,
      dateTo,
      timeFrom: timeFrom ?? undefined,
      timeTo: timeTo ?? undefined,
      peopleCount,
      needSkipper,
      message,
      ownerAmount: ownerAmount.value,
      marketplaceFeeAmount: marketplaceFeeAmount.value,
      customerTotalAmount: customerTotalAmount.value,
      currency,
      publicToken,
      holdPublicId,
      guestLocale,
      hp,
      client_ts,
      experienceId,
      experienceDocumentId,
    },
  };
}

function buildFallbackMailto(p: Payload): string {
  const subject = `Boat request: ${p.boatTitle}`;
  const bodyLines = [
    `Boat: ${p.boatTitle}`,
    `Slug: ${p.boatSlug}`,
    `Name: ${p.name}`,
    `Phone: ${p.phone}`,
    p.email ? `Email: ${p.email}` : null,
    `From: ${p.dateFrom}`,
    `To: ${p.dateTo}`,
    p.peopleCount != null ? `People: ${p.peopleCount}` : null,
    p.needSkipper != null ? `Need skipper: ${p.needSkipper ? "yes" : "no"}` : null,
    p.message ? `Message: ${p.message}` : null,
  ].filter((x): x is string => Boolean(x));

  const to = (process.env.BOOKING_FALLBACK_EMAIL ?? "booking@sharmar.me").trim();

  return "mailto:" + to + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(bodyLines.join("\n"));
}

function firstIpFromXff(xff: string): string | null {
  const first = xff.split(",")[0]?.trim();
  if (!first) return null;
  const v = first.replace(/^\[|\]$/g, "").trim();
  return v.length ? v : null;
}

function getClientIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const ip = firstIpFromXff(xff);
    if (ip) return ip;
  }
  const xri = req.headers.get("x-real-ip");
  if (xri && xri.trim().length) return xri.trim();
  const cf = req.headers.get("cf-connecting-ip");
  if (cf && cf.trim().length) return cf.trim();
  return null;
}

function stableHashHex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function isAuthorizedE2eNotificationSuppression(req: Request): boolean {
  const configuredSecret = (
    process.env.SHARMAR_E2E_TEST_SECRET ?? ""
  ).trim();

  const suppliedSecret = (
    req.headers.get("x-sharmar-e2e-test-secret") ?? ""
  ).trim();

  const suppressionRequested =
    req.headers.get("x-sharmar-e2e-suppress-notifications") === "1";

  if (
    !suppressionRequested ||
    configuredSecret.length < 32 ||
    suppliedSecret.length !== configuredSecret.length
  ) {
    return false;
  }

  try {
    return crypto.timingSafeEqual(
      Buffer.from(suppliedSecret, "utf8"),
      Buffer.from(configuredSecret, "utf8")
    );
  } catch {
    return false;
  }
}

function buildFingerprint(req: Request, ip: string | null): string {
  const ua = req.headers.get("user-agent") ?? "";
  const al = req.headers.get("accept-language") ?? "";
  const ch = req.headers.get("sec-ch-ua") ?? "";
  const plat = req.headers.get("sec-ch-ua-platform") ?? "";
  const mob = req.headers.get("sec-ch-ua-mobile") ?? "";
  const ref = req.headers.get("referer") ?? "";
  const host = req.headers.get("host") ?? "";
  const seed = [ip ?? "", ua, al, ch, plat, mob, ref, host].join("|");
  return stableHashHex(seed).slice(0, 24);
}

type SoftBucket = { count: number; resetAtMs: number; lastSeenMs: number };

function getSoftRateStore(): Map<string, SoftBucket> {
  const g = globalThis as unknown as { __SHARMAR_RL__?: Map<string, SoftBucket> };
  if (!g.__SHARMAR_RL__) g.__SHARMAR_RL__ = new Map<string, SoftBucket>();
  return g.__SHARMAR_RL__;
}

function softRateLimitCheck(
  key: string,
  limit: number,
  windowMs: number
): { allowed: true } | { allowed: false; retryAfterMs: number; count: number } {
  const now = Date.now();
  const store = getSoftRateStore();

  if (store.size > 5000) {
    for (const [k, b] of store.entries()) {
      if (b.resetAtMs <= now) store.delete(k);
    }
  }

  const cur = store.get(key);
  if (!cur || cur.resetAtMs <= now) {
    store.set(key, { count: 1, resetAtMs: now + windowMs, lastSeenMs: now });
    return { allowed: true };
  }

  cur.lastSeenMs = now;

  if (cur.count + 1 > limit) {
    const retryAfterMs = Math.max(0, cur.resetAtMs - now);
    return { allowed: false, retryAfterMs, count: cur.count };
  }

  cur.count += 1;
  store.set(key, cur);
  return { allowed: true };
}

class StrapiHttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

// Booking lifecycle refusals from the CMS (ADR-0003), passed to the client as 409 with a stable code.
const LIFECYCLE_CONFLICT_CODES = new Set([
  "hold_required",
  "hold_not_found",
  "hold_expired",
  "hold_already_used",
  "hold_mismatch",
  "request_mode_unavailable",
  "too_close_to_start",
  "too_many_pending_requests",
  "boat_not_found",
]);

function lifecycleConflictCode(e: unknown): string | null {
  if (!(e instanceof StrapiHttpError) || e.status !== 409 || !isObjectRecord(e.body)) return null;
  const code = typeof e.body.code === "string" ? e.body.code : "";
  return LIFECYCLE_CONFLICT_CODES.has(code) ? code : null;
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

  const txt = await res.text();
  let json: unknown = null;
  try {
    json = txt ? JSON.parse(txt) : null;
  } catch {
    json = txt;
  }

  if (!res.ok) {
    const msg = typeof json === "string" ? json : JSON.stringify(json);
    throw new StrapiHttpError(`Strapi ${init?.method ?? "GET"} failed: ${res.status} ${res.statusText} ${msg}`, res.status, json);
  }

  return json;
}

function internalSecretHeaders(): Record<string, string> {
  const secret = (process.env.SHARMAR_INTERNAL_NOTIFY_SECRET ?? "").trim();
  return secret ? { "x-sharmar-internal-secret": secret } : {};
}

function isObjectRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function extractIdFromStrapiResponse(json: unknown): number {
  if (!isObjectRecord(json)) return 0;

  const id1 = Number(json["id"]);
  if (Number.isFinite(id1) && id1 > 0) return id1;

  const data = json["data"];
  if (isObjectRecord(data)) {
    const id2 = Number(data["id"]);
    if (Number.isFinite(id2) && id2 > 0) return id2;

    const inner = data["data"];
    if (isObjectRecord(inner)) {
      const id3 = Number(inner["id"]);
      if (Number.isFinite(id3) && id3 > 0) return id3;
    }
  }

  return 0;
}

function isDuplicatePublicTokenError(err: unknown): boolean {
  const s = String(err ?? "");
  return s.includes("409 Conflict") && s.toLowerCase().includes("public_token already exists");
}

type OwnerContact = {
  owner_email: string | null;
  owner_phone: string | null;
  owner_whatsapp: string | null;
  owner_viber: string | null;
  // The owner's own language (owner profile); owner e-mails and the owner page use it.
  owner_language: "en" | "ru" | "me" | null;
  notifications_allowed?: boolean;
};

function detectLangFromRequest(req: Request): "en" | "ru" | "me" {
  const ref = String(req.headers.get("referer") || "").trim();

  try {
    if (ref) {
      const u = new URL(ref);
      const first = u.pathname.split("/").filter(Boolean)[0] || "";
      if (first === "ru" || first === "me" || first === "en") return first;
    }
  } catch {}

  return "en";
}

function buildOwnerUrl(req: Request, token: string, ownerLang?: "en" | "ru" | "me" | null): string {
  const lang = ownerLang ?? detectLangFromRequest(req);
  const origin = new URL(req.url).origin;
  return `${origin}/${lang}/owner/${encodeURIComponent(token)}`;
}

async function getOwnerContactBySlug(slug: string): Promise<OwnerContact | null> {
  const json = await strapiFetch(`/api/boats-owner-contact-by-slug/${encodeURIComponent(slug)}`, {
    method: "GET",
    headers: internalSecretHeaders(),
  });

  if (!isRecord(json)) return null;
  if (json.ok !== true) return null;

  const data = isRecord(json.data) ? json.data : null;
  if (!data) return null;

  const owner_email = typeof data.owner_email === "string" && data.owner_email.trim().length ? data.owner_email.trim() : null;
  const owner_phone = typeof data.owner_phone === "string" && data.owner_phone.trim().length ? data.owner_phone.trim() : null;
  const owner_whatsapp = typeof data.owner_whatsapp === "string" && data.owner_whatsapp.trim().length ? data.owner_whatsapp.trim() : null;
  const owner_viber = typeof data.owner_viber === "string" && data.owner_viber.trim().length ? data.owner_viber.trim() : null;
  const notifications_allowed = data.notifications_allowed === true;
  const owner_language =
    data.owner_language === "en" || data.owner_language === "ru" || data.owner_language === "me" ? data.owner_language : null;

  return { owner_email, owner_phone, owner_whatsapp, owner_viber, owner_language, notifications_allowed };
}

async function claimNotificationDelivery(input: {
  deduplicationKey: string;
  requestId: number;
  publicToken: string;
  channel: NotificationResult["channel"];
  provider: string;
}): Promise<{ claimed: boolean }> {
  const json = await strapiFetch("/api/internal/notification-deliveries/claim", {
    method: "POST",
    headers: internalSecretHeaders(),
    body: JSON.stringify({
      data: {
        deduplication_key: input.deduplicationKey,
        request_id: input.requestId,
        public_token: input.publicToken,
        event_type: "booking_request_owner",
        channel: input.channel,
        provider: input.provider,
        metadata: { source: "frontend_api_request" },
      },
    }),
  });

  return { claimed: isRecord(json) ? json.claimed === true : true };
}

async function recordNotificationDelivery(input: {
  deduplicationKey: string;
  result: NotificationResult;
}): Promise<void> {
  await strapiFetch("/api/internal/notification-deliveries/record", {
    method: "POST",
    headers: internalSecretHeaders(),
    body: JSON.stringify({
      data: {
        deduplication_key: input.deduplicationKey,
        provider: input.result.provider,
        status: input.result.accepted ? "accepted" : input.result.attempted ? "failed" : "skipped",
        accepted_at: input.result.accepted ? new Date().toISOString() : null,
        provider_message_id_hash: hashProviderMessageId(input.result.providerMessageId),
        error_code: input.result.errorCode || input.result.skippedReason || null,
        metadata: {
          channel: input.result.channel,
          attempted: input.result.attempted,
          accepted: input.result.accepted,
        },
      },
    }),
  });
}

function emailLocaleFromRequest(req: Request): string {
  try {
    const first = new URL(req.url).pathname.split("/").filter(Boolean)[0] || "";
    if (first === "ru") return "ru";
    if (first === "me") return "me";
    return "en";
  } catch {
    return "en";
  }
}

function supportNoteForLocale(locale: string): string {
  if (locale === "ru") {
    return "Если у вас есть вопросы, ответьте на это письмо или свяжитесь с поддержкой Sharmar.";
  }
  if (locale === "me") {
    return "Ako imate pitanja, odgovorite na ovaj email ili kontaktirajte Sharmar podršku.";
  }
  return "If you have questions, reply to this email or contact Sharmar support.";
}

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  const emailLocale = emailLocaleFromRequest(req);
  const suppressNotifications =
    isAuthorizedE2eNotificationSuppression(req);
  const t0 = Date.now();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    logBookingEvent({ request_id: requestId, result: "bad_request", http_status: 400, latency_ms: Date.now() - t0, error_class: "InvalidJSON" });
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const parsed = parsePayload(body);
  if (!parsed.ok) {
    logBookingEvent({ request_id: requestId, result: "bad_request", http_status: 400, latency_ms: Date.now() - t0, error_class: "ValidationError" });
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const p = parsed.data;
  // Guest-facing text uses the guest's language; owner and admin emails keep emailLocale.
  const guestLocale = p.guestLocale ?? "en";
  const publicToken = p.publicToken && p.publicToken.length ? p.publicToken : crypto.randomUUID();

  const hp = typeof p.hp === "string" ? p.hp.trim() : "";
  if (hp.length) {
    logBookingEvent({ request_id: requestId, public_token: publicToken, boat_slug: p.boatSlug, result: "spam_drop", http_status: 200, latency_ms: Date.now() - t0, reason: "honeypot" });
    return NextResponse.json({ ok: true, id: 0, token: publicToken }, { status: 200, headers: { "cache-control": "no-store" } });
  }

  const clientTs = typeof p.client_ts === "number" && Number.isFinite(p.client_ts) ? p.client_ts : null;
  if (clientTs != null) {
    const delta = Date.now() - clientTs;
    if (Number.isFinite(delta) && delta >= 0 && delta < 1200) {
      logBookingEvent({ request_id: requestId, public_token: publicToken, boat_slug: p.boatSlug, result: "spam_drop", http_status: 200, latency_ms: Date.now() - t0, reason: "too_fast", delta_ms: delta });
      return NextResponse.json({ ok: true, id: 0, token: publicToken }, { status: 200, headers: { "cache-control": "no-store" } });
    }
  }

  const ip = getClientIp(req);
  const fp = buildFingerprint(req, ip);

  const rlKey = `ip:${ip ?? "na"}|fp:${fp}`;
  const rl = softRateLimitCheck(rlKey, 10, 10_000);
  if (!rl.allowed) {
    logBookingEvent({
      request_id: requestId,
      public_token: publicToken,
      boat_slug: p.boatSlug,
      result: "spam_drop",
      http_status: 200,
      latency_ms: Date.now() - t0,
      reason: "soft_rate_limit",
      retry_after_ms: rl.retryAfterMs,
      fingerprint: fp,
      source_ip: ip,
    });
    return NextResponse.json({ ok: true, id: 0, token: publicToken }, { status: 200, headers: { "cache-control": "no-store" } });
  }

  const bookingTz = process.env.BOOKING_TZ ?? "Europe/Podgorica";
  const tf = p.timeFrom && isValidTime(p.timeFrom) ? p.timeFrom : "10:00";
  const tt = p.timeTo && isValidTime(p.timeTo) ? p.timeTo : "18:00";

  const start = toUtcIsoFromLocal(p.dateFrom, tf, bookingTz);
  const end = toUtcIsoFromLocal(p.dateTo, tt, bookingTz);

  if (!start || !end) {
    logBookingEvent({ request_id: requestId, public_token: publicToken, boat_slug: p.boatSlug, result: "bad_request", http_status: 400, latency_ms: Date.now() - t0, error_class: "InvalidDatesTimes" });
    return NextResponse.json(
      { ok: false, error: "Invalid dates/times. Use YYYY-MM-DD and HH:MM.", fallbackMailto: buildFallbackMailto(p) },
      { status: 400, headers: { "cache-control": "no-store" } }
    );
  }

  if (new Date(end).getTime() <= new Date(start).getTime()) {
    logBookingEvent({ request_id: requestId, public_token: publicToken, boat_slug: p.boatSlug, result: "bad_request", http_status: 400, latency_ms: Date.now() - t0, error_class: "InvalidTimeRange" });
    return NextResponse.json(
      { ok: false, error: "Invalid time range (end must be after start).", fallbackMailto: buildFallbackMailto(p) },
      { status: 400, headers: { "cache-control": "no-store" } }
    );
  }

  try {
    const pricing = await resolveBookingPricing({
      boatSlug: p.boatSlug,
      experienceDocumentId: p.experienceDocumentId,
      experienceId: p.experienceDocumentId ? null : p.experienceId ?? null,
      slotStartUtc: start,
      slotEndUtc: end,
      locale: emailLocale,
      requireExperience: false,
    });

    if (!pricing.ok) {
      return NextResponse.json(
        { ok: false, error: pricing.error, code: pricing.error, fallbackMailto: buildFallbackMailto(p) },
        { status: pricing.status, headers: { "cache-control": "no-store" } }
      );
    }

    const ownerAmount = pricing.ownerAmount;
    const marketplaceFeeAmount = pricing.marketplaceFeeAmount;
    const customerTotalAmount = pricing.customerTotalAmount;
    const requestCurrency = pricing.currency;

    const people = p.peopleCount && p.peopleCount >= 1 ? Math.floor(p.peopleCount) : 1;

    // Secret link for the boat owner (confirm / decline). Never returned to the customer;
    // only its sha256 hash is stored in the CMS.
    const ownerToken = crypto.randomBytes(32).toString("base64url");
    const ownerTokenHash = crypto.createHash("sha256").update(ownerToken, "utf8").digest("hex");

    const createBody = {
      data: {
        full_name: p.name,
        phone: p.phone,
        email: p.email && p.email.trim().length ? p.email.trim() : null,
        start_datetime: start,
        end_datetime: end,
        people_count: people,
        need_skipper: Boolean(p.needSkipper),
        notes: p.message && p.message.trim().length ? p.message.trim() : null,
        boat: pricing.boatId,
        ...(pricing.routeId ? { experience: pricing.routeId } : {}),

        status: "new",
        public_token: publicToken,
        owner_token_hash: ownerTokenHash,
        owner_amount: ownerAmount,
        marketplace_fee_amount: marketplaceFeeAmount,
        customer_total_amount: customerTotalAmount,
        currency: requestCurrency,

        contact_method: "phone",

        fingerprint: fp,
        source_ip: ip,
        user_agent: req.headers.get("user-agent"),
      },
    };

    const json = await strapiFetch("/api/request", {
      method: "POST",
      headers: internalSecretHeaders(),
      // The CMS reads every create field, hold_public_id included, from body.data.
      body: JSON.stringify({
        ...createBody,
        data: { ...createBody.data, hold_public_id: p.holdPublicId ?? null, guest_locale: guestLocale },
      }),
    });

    const id = extractIdFromStrapiResponse(json);
    const created = isObjectRecord(json) ? json : {};
    const bookingMode: "instant" | "request" = created.booking_mode === "instant" ? "instant" : "request";
    const ownerResponseDueAt = typeof created.owner_response_due_at === "string" ? created.owner_response_due_at : null;
    const paymentDueAt = typeof created.payment_due_at === "string" ? created.payment_due_at : null;
    let ownerContact: OwnerContact | null = null;
    let ownerNotificationResults: NotificationResult[] = [];

    try {
      ownerContact = await getOwnerContactBySlug(p.boatSlug);
    } catch (e) {
      console.error("OWNER_CONTACT_LOOKUP_FAILED", e);
    }

    // The owner reads in their own language (owner profile), not the guest's; unknown → English.
    const ownerLocale = ownerContact?.owner_language ?? "en";
    const ownerUrl = buildOwnerUrl(req, ownerToken, ownerContact?.owner_language ?? null);

    if (
      id > 0 &&
      BOOKING_TO &&
      resend &&
      !suppressNotifications
    ) {
      try {
	        const mail = bookingAdminEmail({
	          locale: emailLocale,
	          id,
	          boatTitle: p.boatTitle || p.boatSlug,
          boatSlug: p.boatSlug,
          name: p.name,
          phone: p.phone,
          email: p.email || undefined,
          start: formatBookingDateTime(start, emailLocale, bookingTimeZone()),
          end: formatBookingDateTime(end, emailLocale, bookingTimeZone()),
	          people,
	          skipper: Boolean(p.needSkipper),
	          notes: p.message || undefined,
	          ownerAmount,
	          marketplaceFeeAmount,
	          customerTotalAmount,
	          currency: requestCurrency,
	        });

        assertResendSent(await resend.emails.send({
          from: BOOKING_FROM,
          to: BOOKING_TO,
          subject: mail.subject,
          text: mail.text,
        }));
      } catch (e) {
        console.error("EMAIL_SEND_FAILED", e);
      }
    }

    // ADR-0003 §11: the owner is told about a request-mode booking now; an instant booking only after payment.
    if (id > 0 && !suppressNotifications && bookingMode === "request") {
      try {
        ownerNotificationResults = await notifyOwnerOfBookingRequest({
          requestId: id,
          publicToken,
          locale: ownerLocale,
          boatTitle: p.boatTitle || p.boatSlug,
          boatSlug: p.boatSlug,
          ownerUrl,
          start,
          end,
          timeZone: bookingTimeZone(),
          responseDueAt: ownerResponseDueAt,
          people,
          skipper: Boolean(p.needSkipper),
	          ownerContact,
	          ownerAmount,
	          marketplaceFeeAmount,
	          customerTotalAmount,
	          currency: requestCurrency,
	        }, {
          resend,
          bookingFrom: BOOKING_FROM,
          claimDelivery: claimNotificationDelivery,
          recordDelivery: recordNotificationDelivery,
        });
      } catch (e) {
        console.error("OWNER_NOTIFICATION_FAILED", e);
      }
    }

    if (
      id > 0 &&
      p.email &&
      resend &&
      !suppressNotifications
    ) {
      try {
        const mail = bookingCustomerRequestEmail({
          locale: guestLocale,
          boatTitle: p.boatTitle || p.boatSlug,
          customerName: p.name,
	          start: formatBookingDateTime(start, guestLocale, bookingTimeZone()),
	          end: formatBookingDateTime(end, guestLocale, bookingTimeZone()),
          bookingMode,
          deadline: formatBookingDateTime(
            bookingMode === "instant" ? paymentDueAt : ownerResponseDueAt,
            guestLocale,
            bookingTimeZone()
          ) || null,
	          publicToken,
	          supportEmail: BOOKING_TO,
	          supportNote: supportNoteForLocale(guestLocale),
	          ownerAmount,
	          marketplaceFeeAmount,
	          customerTotalAmount,
	          currency: requestCurrency,
	        });

        assertResendSent(await resend.emails.send({
          from: BOOKING_FROM,
          to: p.email,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }));
      } catch (e) {
        console.warn("CUSTOMER_EMAIL_SEND_FAILED", e);
      }
    }

    logBookingEvent({
      request_id: requestId,
      public_token: publicToken,
      boat_slug: p.boatSlug,
      result: "ok",
      http_status: 200,
      latency_ms: Date.now() - t0,
      id,
      fingerprint: fp,
      source_ip: ip,
      e2e_notifications_suppressed: suppressNotifications,
      owner_notifications: ownerNotificationResults.map((r) => ({
        channel: r.channel,
        provider: r.provider,
        attempted: r.attempted,
        accepted: r.accepted,
        skippedReason: r.skippedReason,
        errorCode: r.errorCode,
      })),
    });
    return NextResponse.json(
      {
        ok: true,
        id,
        token: publicToken,
        bookingMode,
        ownerResponseDueAt,
        paymentDueAt,
        notificationsSuppressed: suppressNotifications,
        ownerNotifications: ownerNotificationResults.map((r) => ({
          channel: r.channel,
          provider: r.provider,
          attempted: r.attempted,
          accepted: r.accepted,
          providerMessageId: r.providerMessageId || null,
          skippedReason: r.skippedReason || null,
          errorCode: r.errorCode || null,
        })),
      },
      { status: 200, headers: { "cache-control": "no-store" } }
    );
  } catch (e) {
    const conflictCode = lifecycleConflictCode(e);
    if (conflictCode) {
      logBookingEvent({
        request_id: requestId,
        public_token: publicToken,
        boat_slug: p.boatSlug,
        result: "conflict",
        http_status: 409,
        latency_ms: Date.now() - t0,
        reason: conflictCode,
      });
      return NextResponse.json(
        { ok: false, error: conflictCode, code: conflictCode },
        { status: 409, headers: { "cache-control": "no-store" } }
      );
    }
    if (isDuplicatePublicTokenError(e)) {
      logBookingEvent({
        request_id: requestId,
        public_token: publicToken,
        boat_slug: p.boatSlug,
        result: "spam_drop",
        http_status: 200,
        latency_ms: Date.now() - t0,
        reason: "duplicate_public_token",
        fingerprint: fp,
        source_ip: ip,
      });
      return NextResponse.json({ ok: true, id: 0, token: publicToken }, { status: 200, headers: { "cache-control": "no-store" } });
    }

    const errorClass =
      isRecord(e) && typeof e.name === "string" ? String(e.name) : "Error";
    logBookingEvent({
      request_id: requestId,
      public_token: publicToken,
      boat_slug: p.boatSlug,
      result: "error",
      http_status: 500,
      latency_ms: Date.now() - t0,
      error_class: errorClass,
      fingerprint: fp,
      source_ip: ip,
    });
    return NextResponse.json(
      { ok: false, error: "booking_request_failed", fallbackMailto: buildFallbackMailto(p) },
      { status: 500, headers: { "cache-control": "no-store" } }
    );
  }
}
