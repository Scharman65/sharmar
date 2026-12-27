// Stage 3 — the Sharmar fee paid through Dodo (openspec/changes/stage-3-dodo-payments, ADR-0003 §7–§8).
//
// Checkout: only for a request in awaiting_payment / approved_awaiting_payment, inside its payment window, with its
// time still held, and never twice — one open Dodo checkout per request, the same link on every click. Creating the
// checkout extends the hold to 30 minutes (never past the payment deadline). The amount is the request's fee.
//
// Webhook (signature checked by the controller): every event is stored once by its webhook-id, so a repeated
// delivery changes nothing. Only payment.succeeded confirms a booking, in one transaction with its slot, the payment
// row and the request journal. A payment that arrives after the deadline still confirms when the time is free;
// if the time was taken, the request becomes paid_conflict, the fee is marked for refund, the guest is told and the
// admin alerted. Refunds and disputes never confirm anything: refund.succeeded completes the refund mark.
// E-mails go through the trip-message outbox (one per kind and request, retried).
//
// Database access only through the passed knex/transaction, so all of it is tested on PostgreSQL.

type Knexish = { raw: (sql: string, bindings?: readonly unknown[]) => Promise<any> };

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.rows)) return result.rows;
  return [];
}

export const PAYABLE_STATUSES = ["awaiting_payment", "approved_awaiting_payment"];
export const CHECKOUT_HOLD_MINUTES = 30;
const ACTIVE_SLOT = `(x.status IN ('confirmed', 'deposit_paid', 'paid_pending_owner') OR (x.status = 'hold' AND x.expires_at > ?::timestamptz))`;

export class FeePaymentRejection extends Error {
  constructor(public code: string, public status: number, public extra: Record<string, unknown> = {}) {
    super(code);
  }
}

export type PayableRequest = {
  id: number;
  publicToken: string;
  status: string;
  slotId: number;
  feeCents: number;
  currency: string; // lower case, as stored in payments
  ownerAmount: number | null;
  feeAmount: number;
  totalAmount: number | null;
  email: string | null;
  fullName: string | null;
  phone: string | null;
  locale: string;
  paymentDueAt: string;
  holdUntil: string;
};

export type OpenCheckout = {
  paymentId: number;
  sessionId: string;
  checkoutUrl: string;
  amountCents: number;
  currency: string;
};

export type PrepareResult = { kind: "reuse"; request: PayableRequest; checkout: OpenCheckout } | { kind: "create"; request: PayableRequest };

const naiveIso = (col: string) => `to_char(${col}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const tzIso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---- Checkout ----

// Locks the request (call inside a transaction). Rejects anything that must not be paid now.
export async function prepareDodoCheckout(trx: Knexish, publicToken: string, now: Date): Promise<PrepareResult> {
  const token = String(publicToken || "").trim();
  if (token.length < 8 || token.length > 200) throw new FeePaymentRejection("booking_request_not_found", 404);
  const br = rowsOf(
    await trx.raw(
      `SELECT br.id, br.public_token, br.status, br.marketplace_fee_amount, br.owner_amount, br.customer_total_amount,
              br.currency, br.email, br.full_name, br.phone, br.guest_locale,
              ${naiveIso("br.payment_due_at")} AS payment_due_at,
              (br.payment_due_at IS NOT NULL AND br.payment_due_at > (?::timestamptz AT TIME ZONE 'UTC')) AS in_window
       FROM public.booking_requests br WHERE br.public_token = ? FOR UPDATE`,
      [now.toISOString(), token]
    )
  )[0];
  if (!br) throw new FeePaymentRejection("booking_request_not_found", 404);
  const status = String(br.status || "");
  const paid = rowsOf(
    await trx.raw(`SELECT 1 FROM public.payments WHERE booking_request_id = ? AND status = 'succeeded' LIMIT 1`, [br.id])
  ).length;
  if (paid || status === "confirmed" || status === "completed") throw new FeePaymentRejection("already_paid", 409, { status });
  if (status === "pending_owner") throw new FeePaymentRejection("owner_approval_required", 409, { status });
  if (!PAYABLE_STATUSES.includes(status)) throw new FeePaymentRejection("booking_not_payable", 409, { status });
  if (!br.in_window) throw new FeePaymentRejection("payment_window_over", 409, { status, payment_due_at: br.payment_due_at });

  const slot = rowsOf(
    await trx.raw(
      `SELECT id FROM public.bookings
       WHERE booking_request_id = ? AND status = 'hold' AND expires_at > ?::timestamptz
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [br.id, now.toISOString()]
    )
  )[0];
  if (!slot) throw new FeePaymentRejection("hold_expired", 409, { status });

  const feeAmount = num(br.marketplace_fee_amount);
  const currency = String(br.currency || "").trim().toLowerCase();
  if (feeAmount === null || feeAmount <= 0 || !/^[a-z]{3}$/.test(currency)) {
    throw new FeePaymentRejection("fee_not_configured", 409, { status });
  }
  const feeCents = Math.round(feeAmount * 100);

  // Keep the time for the guest while they pay: 30 minutes, never past the payment deadline.
  const held = rowsOf(
    await trx.raw(
      `UPDATE public.bookings
       SET expires_at = LEAST(
         GREATEST(expires_at, ?::timestamptz + make_interval(mins => ?)),
         (SELECT payment_due_at AT TIME ZONE 'UTC' FROM public.booking_requests WHERE id = ?)
       )
       WHERE id = ?
       RETURNING ${tzIso("expires_at")} AS until`,
      [now.toISOString(), CHECKOUT_HOLD_MINUTES, br.id, slot.id]
    )
  )[0];

  const request: PayableRequest = {
    id: Number(br.id),
    publicToken: String(br.public_token),
    status,
    slotId: Number(slot.id),
    feeCents,
    currency,
    ownerAmount: num(br.owner_amount),
    feeAmount,
    totalAmount: num(br.customer_total_amount),
    email: br.email ? String(br.email) : null,
    fullName: br.full_name ? String(br.full_name) : null,
    phone: br.phone ? String(br.phone) : null,
    locale: br.guest_locale === "ru" || br.guest_locale === "me" ? String(br.guest_locale) : "en",
    paymentDueAt: String(br.payment_due_at),
    holdUntil: String(held?.until || ""),
  };

  const open = rowsOf(
    await trx.raw(
      `SELECT id, amount_cents, lower(currency) AS currency, metadata->>'session_id' AS session_id,
              metadata->>'checkout_url' AS checkout_url
       FROM public.payments
       WHERE provider = 'dodo' AND booking_request_id = ? AND status = 'pending'
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [br.id]
    )
  )[0];
  if (open) {
    const url = String(open.checkout_url || "");
    if (Number(open.amount_cents) === feeCents && open.currency === currency && url.startsWith("https://")) {
      return {
        kind: "reuse",
        request,
        checkout: {
          paymentId: Number(open.id),
          sessionId: String(open.session_id || ""),
          checkoutUrl: url,
          amountCents: feeCents,
          currency,
        },
      };
    }
    // The fee changed or the link is broken: close the old checkout, a new one is made.
    await trx.raw(
      `UPDATE public.payments SET status = 'cancelled', updated_at = now(),
              metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('superseded_at', ?::text)
       WHERE id = ?`,
      [now.toISOString(), open.id]
    );
  }
  return { kind: "create", request };
}

// Reserves the payment row before Dodo is called, so its id goes into the checkout metadata.
export async function reserveDodoPayment(trx: Knexish, request: PayableRequest, now: Date): Promise<number> {
  const n = Number(
    rowsOf(await trx.raw(`SELECT count(*)::int AS n FROM public.payments WHERE provider = 'dodo' AND booking_request_id = ?`, [request.id]))[0]?.n ?? 0
  );
  const row = rowsOf(
    await trx.raw(
      `INSERT INTO public.payments
         (provider, provider_intent_id, amount_cents, currency, status, booking_request_id, booking_id, idempotency_key, metadata, created_at, updated_at)
       VALUES ('dodo', ?, ?, ?, 'pending', ?, ?, ?, ?::jsonb, ?::timestamptz, ?::timestamptz)
       RETURNING id`,
      [
        `sharmar-pending-${request.id}-${n + 1}`,
        request.feeCents,
        request.currency,
        request.id,
        request.slotId,
        `dodo:${request.id}:${n + 1}`,
        JSON.stringify({ purpose: "sharmar_fee", public_token: request.publicToken }),
        now.toISOString(),
        now.toISOString(),
      ]
    )
  )[0];
  return Number(row.id);
}

export async function recordDodoCheckout(
  trx: Knexish,
  paymentId: number,
  checkout: { sessionId: string; checkoutUrl: string }
): Promise<void> {
  await trx.raw(
    `UPDATE public.payments
     SET provider_intent_id = ?, updated_at = now(),
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('session_id', ?::text, 'checkout_url', ?::text)
     WHERE id = ?`,
    [checkout.sessionId, checkout.sessionId, checkout.checkoutUrl, paymentId]
  );
}

// The body sent to Dodo POST /checkouts. Amount in cents of the request's fee; our ids in metadata so the
// webhook finds the payment even before Dodo tells us its payment_id.
export function dodoCheckoutBody(input: {
  request: PayableRequest;
  paymentId: number;
  productId: string;
  returnUrl: string;
  cancelUrl?: string | null;
}): Record<string, unknown> {
  const r = input.request;
  const customer: Record<string, string> = {};
  if (r.email && r.email.includes("@")) customer.email = r.email.trim();
  if (r.fullName) customer.name = r.fullName.trim().slice(0, 100);
  const body: Record<string, unknown> = {
    product_cart: [{ product_id: input.productId, quantity: 1, amount: r.feeCents }],
    return_url: input.returnUrl,
    metadata: {
      sharmar_payment_row: String(input.paymentId),
      sharmar_request_id: String(r.id),
      public_token: r.publicToken,
      purpose: "sharmar_fee",
    },
  };
  if (Object.keys(customer).length) body.customer = customer;
  if (input.cancelUrl) body.cancel_url = input.cancelUrl;
  return body;
}

export function paymentPageUrl(siteUrl: string, lang: string, publicToken: string, returned = false): string {
  const base = siteUrl.replace(/\/+$/, "");
  return `${base}/${lang}/payments/${encodeURIComponent(publicToken)}${returned ? "?returned=1" : ""}`;
}

// ---- Webhook ----

export type DodoEvent = { webhookId: string; type: string; data: Record<string, any> };

export type WebhookOutcome = {
  result:
    | "replay"
    | "confirmed"
    | "confirmed_late"
    | "paid_conflict"
    | "needs_review"
    | "already_recorded"
    | "orphan"
    | "refund_completed"
    | "refund_failed"
    | "dispute_recorded"
    | "payment_closed"
    | "recorded"
    | "ignored";
  bookingRequestId: number | null;
  detail?: string;
};

export function parseDodoEvent(webhookId: string, body: any): DodoEvent {
  const type = String(body?.type || "").trim().toLowerCase();
  const data = body && typeof body.data === "object" && body.data ? body.data : {};
  return { webhookId: String(webhookId || "").trim(), type, data };
}

function metaOf(data: Record<string, any>): Record<string, any> {
  const m = data?.metadata;
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

async function findPayment(trx: Knexish, data: Record<string, any>): Promise<any | null> {
  const meta = metaOf(data);
  const rowId = Number(meta.sharmar_payment_row);
  const sessionId = String(data.checkout_session_id || "").trim();
  const paymentId = String(data.payment_id || "").trim();
  const rows = rowsOf(
    await trx.raw(
      `SELECT * FROM public.payments
       WHERE provider = 'dodo' AND (
         (? > 0 AND id = ?)
         OR (? <> '' AND metadata->>'session_id' = ?)
         OR (? <> '' AND (metadata->>'payment_id' = ? OR provider_intent_id = ?))
       )
       ORDER BY (id = ?) DESC, id DESC
       LIMIT 1
       FOR UPDATE`,
      [
        Number.isInteger(rowId) ? rowId : 0,
        Number.isInteger(rowId) ? rowId : 0,
        sessionId,
        sessionId,
        paymentId,
        paymentId,
        paymentId,
        Number.isInteger(rowId) ? rowId : 0,
      ]
    )
  );
  return rows[0] || null;
}

async function journal(
  trx: Knexish,
  requestId: number,
  from: string | null,
  to: string,
  reason: string,
  details: Record<string, unknown>,
  now: Date
) {
  await trx.raw(
    `INSERT INTO public.booking_request_events (booking_request_id, from_status, to_status, actor, reason, details, created_at)
     VALUES (?, ?, ?, 'payment_provider', ?, ?::jsonb, ?::timestamptz)`,
    [requestId, from, to, reason, JSON.stringify(details), now.toISOString()]
  );
}

async function enqueueKinds(trx: Knexish, requestId: number, kinds: string[], now: Date) {
  for (const kind of kinds) {
    await trx.raw(
      `INSERT INTO public.booking_trip_messages (booking_request_id, kind, created_at)
       VALUES (?, ?, ?::timestamptz) ON CONFLICT (booking_request_id, kind) DO NOTHING`,
      [requestId, kind, now.toISOString()]
    );
  }
}

async function markRefundRequired(trx: Knexish, requestId: number, now: Date) {
  await trx.raw(
    `UPDATE public.booking_requests
     SET external_refund_status = 'required', external_refund_marked_at = coalesce(external_refund_marked_at, ?::timestamptz)
     WHERE id = ? AND external_refund_status = 'none'`,
    [now.toISOString(), requestId]
  );
}

async function setPayment(trx: Knexish, id: number, status: string, patch: Record<string, unknown>, bookingId: number | null = null) {
  await trx.raw(
    `UPDATE public.payments
     SET status = ?, booking_id = coalesce(?, booking_id), updated_at = now(),
         metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb
     WHERE id = ?`,
    [status, bookingId, JSON.stringify(patch), id]
  );
}

// Can this request's time still be given to it? For a slot that expired after the deadline: free of other
// bookings (with the turnaround gap) and of closed time on the same logical boat (busy time from another
// calendar with the turnaround too), and not started yet.
async function slotStillFree(trx: Knexish, slot: any, now: Date): Promise<string | null> {
  if (new Date(String(slot.start_iso)).getTime() <= now.getTime()) return "trip_started";
  if (slot.status === "hold") return null; // still ours: nobody else could take it
  const turnaround = Number(
    rowsOf(
      await trx.raw(`SELECT coalesce((value #>> '{}')::int, 0) AS m FROM public.booking_lifecycle_settings WHERE key = 'turnaround_minutes'`)
    )[0]?.m ?? 0
  );
  const taken = rowsOf(
    await trx.raw(
      `SELECT 1 FROM public.bookings x
       JOIN public.boats xb ON xb.id = x.boat_id
       JOIN public.boats sb ON sb.id = ?
       WHERE xb.document_id = sb.document_id AND x.id <> ? AND ${ACTIVE_SLOT}
         AND x.slot_start_utc < ?::timestamptz + make_interval(mins => ?)
         AND x.slot_end_utc + make_interval(mins => ?) > ?::timestamptz
       LIMIT 1`,
      [slot.boat_id, slot.id, now.toISOString(), slot.end_iso, turnaround, turnaround, slot.start_iso]
    )
  ).length;
  if (taken) return "time_taken";
  const closed = rowsOf(
    await trx.raw(
      `SELECT 1 FROM public.boat_blackouts bb
       JOIN public.boats xb ON xb.id = bb.boat_id
       JOIN public.boats sb ON sb.id = ?
       WHERE xb.document_id = sb.document_id
         AND bb.start_utc < ((?::timestamptz + CASE WHEN bb.closed_by = 'calendar' THEN make_interval(mins => ?) ELSE interval '0' END) AT TIME ZONE 'UTC')
         AND bb.end_utc + CASE WHEN bb.closed_by = 'calendar' THEN make_interval(mins => ?) ELSE interval '0' END > (?::timestamptz AT TIME ZONE 'UTC')
       LIMIT 1`,
      [slot.boat_id, slot.end_iso, turnaround, turnaround, slot.start_iso]
    )
  ).length;
  return closed ? "time_closed" : null;
}

async function onPaymentSucceeded(trx: Knexish, event: DodoEvent, now: Date): Promise<WebhookOutcome> {
  const data = event.data;
  const pay = await findPayment(trx, data);
  if (!pay) return { result: "orphan", bookingRequestId: null, detail: "payment_not_found" };
  const requestId = Number(pay.booking_request_id) || null;
  if (pay.status === "succeeded" || pay.status === "succeeded_needs_review") {
    return { result: "already_recorded", bookingRequestId: requestId };
  }
  const providerPaymentId = String(data.payment_id || "").trim();
  const total = Number(data.total_amount);
  const tax = Number(data.tax || 0);
  const currency = String(data.currency || "").trim().toLowerCase();
  const evidence = {
    payment_id: providerPaymentId,
    provider_status: String(data.status || "succeeded"),
    total_amount: Number.isFinite(total) ? total : null,
    paid_currency: currency,
    webhook_id: event.webhookId,
    paid_at: now.toISOString(),
  };
  if (!requestId) {
    await setPayment(trx, pay.id, "succeeded_needs_review", { ...evidence, review: "no_request" });
    return { result: "needs_review", bookingRequestId: null, detail: "no_request" };
  }

  const br = rowsOf(await trx.raw(`SELECT id, status FROM public.booking_requests WHERE id = ? FOR UPDATE`, [requestId]))[0];
  if (!br) {
    await setPayment(trx, pay.id, "succeeded_needs_review", { ...evidence, review: "request_missing" });
    return { result: "needs_review", bookingRequestId: null, detail: "request_missing" };
  }
  const from = String(br.status || "");

  const amountOk =
    currency === String(pay.currency || "").toLowerCase() &&
    Number.isFinite(total) &&
    (total === Number(pay.amount_cents) || (Number.isFinite(tax) && total - tax === Number(pay.amount_cents)));
  const otherPaid = rowsOf(
    await trx.raw(`SELECT id FROM public.payments WHERE booking_request_id = ? AND status = 'succeeded' AND id <> ? LIMIT 1`, [
      requestId,
      pay.id,
    ])
  ).length;

  const review = async (why: string, refund: boolean): Promise<WebhookOutcome> => {
    await setPayment(trx, pay.id, "succeeded_needs_review", { ...evidence, review: why });
    if (refund) await markRefundRequired(trx, requestId, now);
    await journal(trx, requestId, from, from, `dodo_payment_${why}`, { payment_row: pay.id, ...evidence }, now);
    await enqueueKinds(trx, requestId, ["admin_payment_review"], now);
    return { result: "needs_review", bookingRequestId: requestId, detail: why };
  };

  if (otherPaid) return review("double_payment", false);
  if (!amountOk) return review("amount_mismatch", false);

  const slot = rowsOf(
    await trx.raw(
      `SELECT id, boat_id, status, ${tzIso("slot_start_utc")} AS start_iso, ${tzIso("slot_end_utc")} AS end_iso
       FROM public.bookings WHERE booking_request_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [requestId]
    )
  )[0];

  if (from === "confirmed" && slot?.status === "confirmed") {
    // Confirmed by hand earlier (no payment on record): this is its payment.
    await setPayment(trx, pay.id, "succeeded", evidence, Number(slot.id));
    await journal(trx, requestId, from, from, "dodo_payment_succeeded", { payment_row: pay.id, ...evidence }, now);
    return { result: "confirmed", bookingRequestId: requestId, detail: "already_confirmed" };
  }

  const open = PAYABLE_STATUSES.includes(from) || from === "payment_expired";
  if (!open || !slot) {
    // Paid for a request that can no longer happen (declined, cancelled, owner_expired, ...): refund.
    await setPayment(trx, pay.id, "succeeded", { ...evidence, review: "request_not_open" });
    await markRefundRequired(trx, requestId, now);
    await journal(trx, requestId, from, from, "dodo_payment_request_not_open", { payment_row: pay.id, ...evidence }, now);
    await enqueueKinds(trx, requestId, ["guest_paid_conflict", "admin_paid_conflict"], now);
    return { result: "paid_conflict", bookingRequestId: requestId, detail: "request_not_open" };
  }

  let why = await slotStillFree(trx, slot, now);
  if (!why) {
    await trx.raw("SAVEPOINT dodo_confirm_slot");
    try {
      await trx.raw(
        `UPDATE public.bookings
         SET status = 'confirmed', confirmed_at = coalesce(confirmed_at, ?::timestamptz), payment_intent_id = ?
         WHERE id = ?`,
        [now.toISOString(), providerPaymentId || null, slot.id]
      );
      await trx.raw("RELEASE SAVEPOINT dodo_confirm_slot");
    } catch (err: any) {
      await trx.raw("ROLLBACK TO SAVEPOINT dodo_confirm_slot");
      why = `slot_refused_${String(err?.code || "error")}`;
    }
  }

  if (why) {
    await setPayment(trx, pay.id, "succeeded", { ...evidence, conflict: why });
    await trx.raw(
      `UPDATE public.booking_requests SET status = 'paid_conflict', updated_at = (?::timestamptz AT TIME ZONE 'UTC') WHERE id = ?`,
      [now.toISOString(), requestId]
    );
    await markRefundRequired(trx, requestId, now);
    await journal(trx, requestId, from, "paid_conflict", "dodo_paid_conflict", { payment_row: pay.id, conflict: why, ...evidence }, now);
    await enqueueKinds(trx, requestId, ["guest_paid_conflict", "admin_paid_conflict"], now);
    return { result: "paid_conflict", bookingRequestId: requestId, detail: why };
  }

  await setPayment(trx, pay.id, "succeeded", evidence, Number(slot.id));
  await trx.raw(
    `UPDATE public.booking_requests SET status = 'confirmed', updated_at = (?::timestamptz AT TIME ZONE 'UTC') WHERE id = ?`,
    [now.toISOString(), requestId]
  );
  const late = from === "payment_expired";
  await journal(
    trx,
    requestId,
    from,
    "confirmed",
    late ? "dodo_payment_succeeded_late" : "dodo_payment_succeeded",
    { payment_row: pay.id, ...evidence },
    now
  );
  await enqueueKinds(trx, requestId, ["guest_booking_paid", "owner_booking_paid", "owner_push_booking_paid"], now);
  return { result: late ? "confirmed_late" : "confirmed", bookingRequestId: requestId };
}

async function onRefund(trx: Knexish, event: DodoEvent, now: Date, succeeded: boolean): Promise<WebhookOutcome> {
  const data = event.data;
  const paymentId = String(data.payment_id || "").trim();
  const pay = paymentId
    ? rowsOf(
        await trx.raw(
          `SELECT * FROM public.payments WHERE provider = 'dodo' AND (metadata->>'payment_id' = ? OR provider_intent_id = ?) ORDER BY id DESC LIMIT 1 FOR UPDATE`,
          [paymentId, paymentId]
        )
      )[0]
    : null;
  if (!pay || !pay.booking_request_id) return { result: "orphan", bookingRequestId: null, detail: "refund_payment_not_found" };
  const requestId = Number(pay.booking_request_id);
  const refund = {
    refund_id: String(data.refund_id || ""),
    amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
    currency: String(data.currency || "").toLowerCase(),
    is_partial: Boolean(data.is_partial),
    status: succeeded ? "succeeded" : "failed",
    at: now.toISOString(),
  };
  await trx.raw(
    `UPDATE public.payments
     SET updated_at = now(),
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('refunds', coalesce(metadata->'refunds', '[]'::jsonb) || ?::jsonb)
     WHERE id = ?`,
    [JSON.stringify([refund]), pay.id]
  );
  const br = rowsOf(await trx.raw(`SELECT status FROM public.booking_requests WHERE id = ? FOR UPDATE`, [requestId]))[0];
  const status = String(br?.status || "");
  if (succeeded) {
    await trx.raw(
      `UPDATE public.booking_requests
       SET external_refund_status = 'completed',
           external_refund_marked_at = coalesce(external_refund_marked_at, ?::timestamptz),
           external_refund_completed_at = ?::timestamptz
       WHERE id = ?`,
      [now.toISOString(), now.toISOString(), requestId]
    );
    await journal(trx, requestId, status, status, "dodo_refund_succeeded", refund, now);
    return { result: "refund_completed", bookingRequestId: requestId };
  }
  await journal(trx, requestId, status, status, "dodo_refund_failed", refund, now);
  await enqueueKinds(trx, requestId, ["admin_payment_review"], now);
  return { result: "refund_failed", bookingRequestId: requestId };
}

async function onDispute(trx: Knexish, event: DodoEvent, now: Date): Promise<WebhookOutcome> {
  const data = event.data;
  const paymentId = String(data.payment_id || "").trim();
  const pay = paymentId
    ? rowsOf(
        await trx.raw(
          `SELECT id, booking_request_id FROM public.payments WHERE provider = 'dodo' AND (metadata->>'payment_id' = ? OR provider_intent_id = ?) ORDER BY id DESC LIMIT 1`,
          [paymentId, paymentId]
        )
      )[0]
    : null;
  if (!pay || !pay.booking_request_id) return { result: "orphan", bookingRequestId: null, detail: "dispute_payment_not_found" };
  const requestId = Number(pay.booking_request_id);
  const status = String(rowsOf(await trx.raw(`SELECT status FROM public.booking_requests WHERE id = ?`, [requestId]))[0]?.status || "");
  const what = event.type.replace(/^dispute\./, "");
  await journal(
    trx,
    requestId,
    status,
    status,
    `dodo_dispute_${what}`.slice(0, 60),
    { dispute_id: String(data.dispute_id || ""), dispute_status: String(data.dispute_status || ""), amount: data.amount ?? null },
    now
  );
  if (what === "opened" || what === "lost") await enqueueKinds(trx, requestId, ["admin_payment_dispute"], now);
  return { result: "dispute_recorded", bookingRequestId: requestId, detail: what };
}

async function onPaymentClosed(trx: Knexish, event: DodoEvent): Promise<WebhookOutcome> {
  const pay = await findPayment(trx, event.data);
  if (!pay) return { result: "orphan", bookingRequestId: null, detail: "payment_not_found" };
  const status = event.type === "payment.failed" ? "failed" : "cancelled";
  const patch = {
    payment_id: String(event.data.payment_id || ""),
    provider_status: String(event.data.status || status),
    error: event.data.error_message ? String(event.data.error_message).slice(0, 200) : null,
  };
  if (pay.status === "pending") await setPayment(trx, pay.id, status, patch);
  return { result: "payment_closed", bookingRequestId: Number(pay.booking_request_id) || null, detail: status };
}

// One transaction per event. Storing the webhook-id first makes a repeated delivery a no-op.
export async function applyDodoEvent(trx: Knexish, event: DodoEvent, rawBody: unknown, now: Date): Promise<WebhookOutcome> {
  if (!event.webhookId) return { result: "ignored", bookingRequestId: null, detail: "no_webhook_id" };
  const stored = rowsOf(
    await trx.raw(
      `INSERT INTO public.dodo_webhook_events (webhook_id, event_type, provider_intent_id, payload, received_at)
       VALUES (?, ?, ?, ?::jsonb, ?::timestamptz)
       ON CONFLICT (webhook_id) DO NOTHING
       RETURNING id`,
      [
        event.webhookId,
        event.type,
        String(event.data.payment_id || event.data.refund_id || event.data.dispute_id || "").slice(0, 200) || null,
        JSON.stringify(rawBody ?? {}),
        now.toISOString(),
      ]
    )
  )[0];
  if (!stored) return { result: "replay", bookingRequestId: null };

  let outcome: WebhookOutcome;
  if (event.type === "payment.succeeded") outcome = await onPaymentSucceeded(trx, event, now);
  else if (event.type === "payment.failed" || event.type === "payment.cancelled") outcome = await onPaymentClosed(trx, event);
  else if (event.type === "refund.succeeded") outcome = await onRefund(trx, event, now, true);
  else if (event.type === "refund.failed") outcome = await onRefund(trx, event, now, false);
  else if (event.type.startsWith("dispute.")) outcome = await onDispute(trx, event, now);
  else outcome = { result: "recorded", bookingRequestId: null, detail: event.type || "unknown" };

  await trx.raw(`UPDATE public.dodo_webhook_events SET result = ?, booking_request_id = ? WHERE id = ?`, [
    outcome.detail ? `${outcome.result}:${outcome.detail}`.slice(0, 120) : outcome.result,
    outcome.bookingRequestId,
    stored.id,
  ]);
  return outcome;
}
