import {
  dodoIdempotencyConflicts,
  extractDodoStatusDecision,
  getHeaderValue,
  parseDodoMetadata,
  resolveDodoApiBaseUrl,
  shouldApplyDodoStatusUpdate,
  stableDodoIdempotencyHash,
  verifyDodoWebhookSignature,
} from "../services/dodo";
import { boatDocumentForRequest, refreshBeforeDecision } from "../../booking/services/calendar-sync";
import { safeEqual } from "../../../utils/internalSecret";
import {
  FeePaymentRejection,
  applyDodoEvent,
  dodoCheckoutBody,
  parseDodoEvent,
  paymentPageUrl,
  prepareDodoCheckout,
  recordDodoCheckout,
  reserveDodoPayment,
} from "../services/fee-payment";
import { PAYABLE_STATUSES } from "../../booking-request/services/lifecycle";
import { expireLifecycle } from "../../booking-request/services/lifecycle-db";
import { deliverBookingMessagesNow } from "../../booking-request/services/notify-now";
import { localizedColumnSql, siteLangOf } from "../../../utils/localizedTitle";

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function amountCentsMatchesFee(amountCents: unknown, feeAmount: unknown): boolean {
  const cents = numberOrNull(amountCents);
  const fee = numberOrNull(feeAmount);
  if (cents === null || fee === null) return false;
  return Math.round(cents) === Math.round(roundMoney(fee) * 100);
}

function paymentSplitPayload(input: {
  amount_cents: unknown;
  currency: unknown;
  owner_amount: unknown;
  marketplace_fee_amount: unknown;
  customer_total_amount: unknown;
}) {
  const amountCents = numberOrNull(input.amount_cents);
  const ownerAmount = numberOrNull(input.owner_amount);
  const marketplaceFeeAmount = numberOrNull(input.marketplace_fee_amount);
  const customerTotalAmount = numberOrNull(input.customer_total_amount);
  const currency = String(input.currency || "").trim().toUpperCase();
  const consistencyOk = amountCentsMatchesFee(amountCents, marketplaceFeeAmount);

  return {
    amount_cents: amountCents,
    currency: currency || null,
    pricing: {
      owner_amount: ownerAmount,
      marketplace_fee_amount: marketplaceFeeAmount,
      customer_total_amount: customerTotalAmount,
      currency: currency || null,
    },
    payment_consistency: {
      ok: consistencyOk,
      expected_amount_cents:
        marketplaceFeeAmount !== null ? Math.round(roundMoney(marketplaceFeeAmount) * 100) : null,
      actual_amount_cents: amountCents,
    },
  };
}

export default {
  async health(ctx) {
    ctx.status = 200;
    ctx.body = { ok: true, service: 'payments', ts: new Date().toISOString() };
  },

  async createIntent(ctx) {
    ctx.set("X-Payments-Code","green_20260205_164849");
    const cfg = strapi.config.get("payments") as any;
    if (!cfg?.enabled) {
      ctx.status = 503;
      ctx.body = { error: "payments_disabled" };
      return;
    }

    const idk = String(
      ctx.request.headers["idempotency-key"] ||
        ctx.request.headers["x-idempotency-key"] ||
        ""
    ).trim();

    if (!idk) {
      ctx.status = 400;
      ctx.body = { error: "idempotency_key_required" };
      return;
    }

    const publicToken = String(
      (ctx.request.body &&
        (ctx.request.body.public_token || ctx.request.body.publicToken)) ||
        ""
    ).trim();

    if (!publicToken) {
      ctx.status = 400;
      ctx.body = { error: "public_token_required" };
      return;
    }

    const idempotencyRequestHash = stableDodoIdempotencyHash({
      public_token: publicToken,
    });

    const existing = await strapi.db.connection
      .select(
        "id",
        "provider",
        "provider_intent_id",
        "amount_cents",
        "currency",
        "status",
        "booking_request_id",
        "metadata"
      )
      .from("public.payments")
      .where("idempotency_key", idk)
      .first();

      if (existing) {
        const meta = parseDodoMetadata(existing.metadata);
        if (dodoIdempotencyConflicts(meta, idempotencyRequestHash)) {
        ctx.status = 409;
        ctx.body = { error: "idempotency_key_conflict" };
        return;
      }
      ctx.status = 200;
      ctx.body = {
        payment_id: existing.id,
        provider: existing.provider,
        provider_intent_id: existing.provider_intent_id,
        client_secret: meta.client_secret || null,
        session_id: meta.session_id || null,
        checkout_url: meta.checkout_url || null,
        amount_cents: existing.amount_cents,
        currency: existing.currency,
          status: existing.status,
          booking_request_id: existing.booking_request_id,
          ...paymentSplitPayload({
            amount_cents: existing.amount_cents,
            currency: existing.currency,
            owner_amount: meta.owner_amount,
            marketplace_fee_amount: meta.marketplace_fee_amount,
            customer_total_amount: meta.customer_total_amount,
          }),
        };
        return;
      }

    // Lazy expiry first, so a passed payment deadline is never paid (ADR-0003 §7.1).
    await expireLifecycle(strapi.db.connection);

    const br = await strapi.db.query("api::booking-request.booking-request").findOne({
      where: { public_token: publicToken },
      select: ["id", "status", "public_token"],
    });

    if (!br) {
      ctx.status = 404;
      ctx.body = { error: "booking_request_not_found" };
      return;
    }

    const brStatus = String(br.status || "").toLowerCase();

    // ADR-0003 §7.1: the fee is paid only from awaiting_payment (instant) or
    // approved_awaiting_payment (request mode). A confirmed booking is already paid.
    if (!PAYABLE_STATUSES.has(brStatus)) {
      ctx.status = 409;
      ctx.body = {
        error: brStatus === "pending_owner" ? "owner_approval_required" : "booking_not_payable",
        status: br.status,
        required_statuses: Array.from(PAYABLE_STATUSES),
      };
      return;
    }

    // Legacy Stripe replay path below still reads this flag; it is removed with the Stripe code (ADR-0003 stage 3).
    const allowBeforeOwner = String(process.env.PAYMENTS_ALLOW_BEFORE_OWNER_APPROVAL || "").toLowerCase() === "true";

    const r = await strapi.db.connection.raw(
      `
      select
        count(l.boat_id) as boats_cnt,
        min(l.boat_id) as boat_id,
        br.start_datetime as start_datetime,
        br.end_datetime as end_datetime,
        br.marketplace_fee_amount as marketplace_fee_amount,
        br.customer_total_amount as customer_total_amount,
        br.owner_amount as owner_amount,
        br.currency as br_currency,
        min(b.title) as boat_title,
        min(b.slug) as boat_slug,
        min(e.title) as route_title,
        min(e.slug) as route_slug,
        min(e.duration_hours) as route_duration_hours,
        min(b.listing_type) as listing_type,
        min(b.currency) as currency

      from public.booking_requests br
      left join public.booking_requests_boat_lnk l
        on l.booking_request_id = br.id
      left join public.boats b
        on b.id = l.boat_id
      left join public.booking_requests_experience_lnk el
        on el.booking_request_id = br.id
      left join public.experiences e
        on e.id = el.experience_id
      where br.id = ?
      group by br.id
      `,
      [br.id]
    );

    const row = (r && (r.rows?.[0] || (Array.isArray(r[0]) ? r[0][0] : r[0]))) as any;

    // The payment page names the boat and the route in its language (body.locale), else in the guest's (26.12.2026).
    if (row) {
      const lang = siteLangOf(ctx.request.body?.locale);
      const named = await strapi.db.connection.raw(
        `SELECT ${localizedColumnSql("boats", "title", "b", "coalesce(?::text, br.guest_locale)")} AS boat_title,
                ${localizedColumnSql("experiences", "title", "e", "coalesce(?::text, br.guest_locale)")} AS route_title
           FROM public.booking_requests br
           LEFT JOIN public.booking_requests_boat_lnk l ON l.booking_request_id = br.id
           LEFT JOIN public.boats b ON b.id = l.boat_id
           LEFT JOIN public.booking_requests_experience_lnk el ON el.booking_request_id = br.id
           LEFT JOIN public.experiences e ON e.id = el.experience_id
          WHERE br.id = ?
          ORDER BY b.id NULLS LAST
          LIMIT 1`,
        [lang, lang, br.id]
      );
      const n = (named?.rows?.[0] ?? (Array.isArray(named?.[0]) ? named[0][0] : null)) as any;
      if (n?.boat_title) row.boat_title = n.boat_title;
      if (n?.route_title) row.route_title = n.route_title;
    }

    const boatsCnt = Number(row?.boats_cnt || 0);
    const boatId = row?.boat_id != null ? Number(row.boat_id) : null;
    const marketplaceFeeAmount = (row?.marketplace_fee_amount) != null ? Number(row.marketplace_fee_amount) : null;
    const customerTotalAmount = (row?.customer_total_amount) != null ? Number(row.customer_total_amount) : null;
    const ownerAmount = (row?.owner_amount) != null ? Number(row.owner_amount) : null;
    const brCurrency = (row?.br_currency) != null ? String(row.br_currency).trim() : "";
        const listingType = (row?.listing_type) != null ? String(row.listing_type).trim().toLowerCase() : "";
        const currency = brCurrency || ((row?.currency) != null ? String(row.currency).trim() : "");
    if (boatsCnt !== 1 || !boatId) {
      ctx.status = 409;
      ctx.body = { error: "booking_request_boat_invalid", boats_cnt: boatsCnt };
      return;
    }
    if (!listingType) {
            ctx.status = 409;
            ctx.body = { error: "listing_type_not_configured" };
            return;
        }
        if (listingType !== "rent") {
            ctx.status = 409;
            ctx.body = { error: "listing_type_not_rent", listing_type: listingType };
            return;
        }

    if (
      ownerAmount == null ||
      marketplaceFeeAmount == null ||
      customerTotalAmount == null ||
      !Number.isFinite(ownerAmount) ||
      !Number.isFinite(marketplaceFeeAmount) ||
      !Number.isFinite(customerTotalAmount) ||
      ownerAmount <= 0 ||
      marketplaceFeeAmount <= 0 ||
      customerTotalAmount <= 0
    ) {
      ctx.status = 409;
      ctx.body = { error: "payment_breakdown_not_configured" };
      return;
    }

    const chargeAmount = marketplaceFeeAmount;
    const amountSource = "marketplace_fee";

    if (!chargeAmount || !Number.isFinite(chargeAmount) || !(chargeAmount > 0)) {

      ctx.status = 409;
      ctx.body = { error: "payment_amount_not_configured" };
      return;
    }

    if (!currency) {
      ctx.status = 409;
      ctx.body = { error: "currency_not_configured" };
      return;
    }

    const amountCents = Math.round(chargeAmount * 100);
    if (!(amountCents > 0)) {
      ctx.status = 409;
      ctx.body = { error: "payment_amount_invalid" };
      return;
    }

    const paymentPageContext = (actualAmountCents: unknown, actualCurrency: unknown = currency) => ({
      booking_request: {
        id: br.id,
        public_token: br.public_token || publicToken,
        start_datetime: row?.start_datetime || null,
        end_datetime: row?.end_datetime || null,
        boat: {
          id: boatId,
          title: row?.boat_title || null,
          slug: row?.boat_slug || null,
        },
        experience: row?.route_title || row?.route_slug || row?.route_duration_hours
          ? {
              title: row?.route_title || null,
              slug: row?.route_slug || null,
              duration_hours: row?.route_duration_hours ?? null,
            }
          : null,
      },
      ...paymentSplitPayload({
        amount_cents: actualAmountCents,
        currency: actualCurrency,
        owner_amount: ownerAmount,
        marketplace_fee_amount: marketplaceFeeAmount,
        customer_total_amount: customerTotalAmount,
      }),
    });


    // terminal_succeeded_v1: if already succeeded for this booking_request, do NOT create new intents
    // STRICT: treat as terminal only when status=succeeded AND provider evidence says succeeded
    const findSucceededPayment = async () => {
      const row = await strapi.db.connection
        .select(
          "id",
          "provider",
          "provider_intent_id",
          "amount_cents",
          "currency",
          "status",
          "booking_request_id",
          "metadata"
        )
        .from("public.payments")
        .where({ provider: "stripe", booking_request_id: br.id })
        .where("status", "succeeded")
        .andWhere(function () {
          this.whereRaw("(metadata->>\x27provider_status\x27)=\x27succeeded\x27")
            .orWhereRaw("lower(coalesce(metadata->>\x27last_event_type\x27,\x27\x27))=\x27payment_intent.succeeded\x27");
        })
        .orderByRaw("coalesce(updated_at, created_at) desc nulls last, id desc")
        .first();
      return row || null;
    };

    const succ0 = await findSucceededPayment();
    if (succ0) {
      // ensureBooking_terminal_succeeded_v1: link succeeded payment -> booking (idempotent)
      try {
        const hasBookingId = (succ0 as any).booking_id;
        const brId = (succ0 as any).booking_request_id;

        if (!hasBookingId && brId) {
          const knex = strapi.db.connection;
          await knex.transaction(async (trx) => {
            await trx.raw("select pg_advisory_xact_lock(hashtext(?))", ["ensure_booking:" + String(succ0.provider_intent_id)]);

            const rbr = await trx.raw(
              `
              select
                br.id as booking_request_id,
                br.status as br_status,
                br.start_datetime,
                br.end_datetime,
                br.full_name,
                br.phone,
                br.email,
                l.boat_id,
                coalesce(b.instant_booking,false) as instant_booking
              from public.booking_requests br
              join public.booking_requests_boat_lnk l
                on l.booking_request_id = br.id
              left join public.boats b
                on b.id = l.boat_id
              where br.id = ?
              limit 1
              `,
              [brId]
            );

            const brRow =
              (rbr &&
                ((rbr.rows && rbr.rows[0]) ||
                  (Array.isArray(rbr[0]) ? rbr[0][0] : rbr[0]))) as any;

            const brSt = String((brRow && ((brRow.br_status !== undefined ? brRow.br_status : brRow.status))) || "").toLowerCase();
            const isInstantBooking = Boolean(brRow?.instant_booking);
            const shouldPendingOwner = !isInstantBooking && allowBeforeOwner && (brSt === "new" || brSt === "pending");
            const boatId = brRow && brRow.boat_id != null ? Number(brRow.boat_id) : null;
            const startDt = brRow ? brRow.start_datetime : null;
            const endDt = brRow ? brRow.end_datetime : null;

            const toIso = (v: any) => {
              try {
                const d = (v instanceof Date) ? v : new Date(v);
                if (!d || isNaN(d.getTime())) return null;
                return d.toISOString();
              } catch {
                return null;
              }
            };

            const startIso = toIso(startDt);
            const endIso = toIso(endDt);

            if (!(boatId && startIso && endIso)) return;

            const depAmount =
              (succ0 as any).amount_cents != null
                ? Number((succ0 as any).amount_cents) / 100.0
                : 0;

            const cur = String((succ0 as any).currency || "EUR");

            const insB = await trx.raw(
              `
              insert into public.bookings
                (boat_id, slot_start_utc, slot_end_utc, status, payment_intent_id, deposit_amount, currency, customer_name, customer_phone, customer_email, created_at)
              values
                (?, (?::timestamptz), (?::timestamptz), (case when (?::boolean) then 'paid_pending_owner'::text else 'deposit_paid'::text end), ?, ?, ?, ?, ?, ?, now())
              on conflict (boat_id, slot_start_utc, slot_end_utc)
                where (status = any (array['hold'::text,'deposit_paid'::text,'paid_pending_owner'::text,'confirmed'::text]))
              do nothing
              returning id
              `,
              [
                boatId,
                String(startIso),
                String(endIso),
                shouldPendingOwner,
                String((succ0 as any).provider_intent_id),
                depAmount,
                cur,
                String(brRow.full_name || ""),
                String(brRow.phone || ""),
                String(brRow.email || ""),
              ]
            );

            let bookingId: any =
              (insB && (insB.rows?.[0]?.id || (Array.isArray(insB[0]) ? insB[0][0]?.id : null))) || null;

            if (!bookingId) {
              const selB = await trx.raw(
                `
                select id, payment_intent_id
              from public.bookings
                where boat_id = ?
                  and slot_start_utc = (?::timestamptz)
                  and slot_end_utc   = (?::timestamptz)
                  and status in ('hold','deposit_paid','paid_pending_owner','confirmed')
                order by id desc
                limit 1
                `,
                [boatId, String(startIso), String(endIso)]
              );

              bookingId =
                (selB && (selB.rows?.[0]?.id || (Array.isArray(selB[0]) ? selB[0][0]?.id : null))) || null;

            const existingB =
              (selB &&
                ((selB.rows && selB.rows[0]) ||
                  (Array.isArray(selB[0]) ? selB[0][0] : null))) as any;

            const existingIntent = existingB && existingB.payment_intent_id != null ? String(existingB.payment_intent_id) : null;
            if (existingIntent && existingIntent !== String((succ0 as any).provider_intent_id)) {
              const e: any = new Error("booking_conflict_other_intent");
              e.code = "booking_conflict_other_intent";
              e.existing_intent_id = existingIntent;
              throw e;
            }

            }

            if (bookingId) {
              await trx.raw(
                `
                update public.payments
                   set booking_id = coalesce(booking_id, ?),
                       updated_at = now()
                 where provider = 'stripe'
                   and provider_intent_id = ?
                `,
                [bookingId, String((succ0 as any).provider_intent_id)]
              );
            }
          });

          // refresh succ0.booking_id for response payload
          const refreshed = await strapi.db.connection
            .select("booking_id")
            .from("public.payments")
            .where({ provider: "stripe", provider_intent_id: (succ0 as any).provider_intent_id })
            .first();
          if (refreshed && (refreshed as any).booking_id) {
            (succ0 as any).booking_id = (refreshed as any).booking_id;
          }
        }
      } catch (_) {
        // best-effort; intent must still return succeeded
      }

      const metaS = (succ0.metadata as any) || {};
      ctx.set("X-Payments-Intent-Impl", "terminal_succeeded_v1");
      ctx.status = 200;
      ctx.body = {
        payment_id: succ0.id,
        provider: succ0.provider,
        provider_intent_id: succ0.provider_intent_id,
        client_secret: metaS.client_secret || null,
        amount_cents: succ0.amount_cents,
        currency: succ0.currency,
        status: succ0.status,
        booking_request_id: succ0.booking_request_id,
        ...paymentPageContext(succ0.amount_cents, succ0.currency),
      };
      return;
    }

    // single_active_intent_v1: reuse existing active payment for this booking_request (avoid duplicates under concurrency)
    const findActivePayment = async () => {
      const row = await strapi.db.connection
        .select(
          "id",
          "provider",
          "provider_intent_id",
          "amount_cents",
          "currency",
          "status",
          "booking_request_id",
          "metadata"
        )
        .from("public.payments")
        .where({ provider: "stripe", booking_request_id: br.id })
        .whereIn("status", ["created", "processing", "requires_capture", "authorized"])
        .orderByRaw("coalesce(updated_at, created_at) desc nulls last, id desc")
        .first();
      return row || null;
    };

    const active0 = await findActivePayment();
    if (active0) {
      if (!amountCentsMatchesFee(active0.amount_cents, marketplaceFeeAmount)) {
        ctx.status = 409;
        ctx.body = {
          error: "payment_fee_mismatch",
          payment_id: active0.id,
          booking_request_id: active0.booking_request_id,
          payment_consistency: paymentSplitPayload({
            amount_cents: active0.amount_cents,
            currency: active0.currency,
            owner_amount: ownerAmount,
            marketplace_fee_amount: marketplaceFeeAmount,
            customer_total_amount: customerTotalAmount,
          }).payment_consistency,
        };
        return;
      }

      const meta0 = (() => {
        const m: any = (active0 as any).metadata;
        if (!m) return {};
        if (typeof m === "string") {
          try { return JSON.parse(m); } catch { return {}; }
        }
        return m;
      })();
      ctx.set("X-Payments-Intent-Impl", "single_active_intent_v1");
      ctx.status = 200;
      ctx.body = {
        payment_id: active0.id,
        provider: active0.provider,
        provider_intent_id: active0.provider_intent_id,
        client_secret: meta0.client_secret || null,
        amount_cents: active0.amount_cents,
        currency: active0.currency,
        status: active0.status,
        booking_request_id: active0.booking_request_id,
        ...paymentPageContext(active0.amount_cents, active0.currency),
      };
      return;
    }

    const paymentProvider = String(cfg?.provider || "stripe").toLowerCase();

    if (paymentProvider === "dodo") {
      // Stage 3 (ADR-0003 §7): one open Dodo checkout per request, the request's fee, the hold kept for
      // 30 minutes while the guest pays. The request row is locked, so a double click gets the same link.
      const dodoCfg = strapi.service("api::payment.payment").getConfig().dodo;
      const siteUrl = String(process.env.PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
      if (!dodoCfg.apiKey || !dodoCfg.productId || !/^https:\/\//.test(siteUrl)) {
        ctx.status = 503;
        ctx.body = { error: "dodo_not_configured" };
        return;
      }
      let dodoBase: string;
      try {
        dodoBase = resolveDodoApiBaseUrl({ env: dodoCfg.env, apiBaseUrl: dodoCfg.apiBaseUrl });
      } catch (e) {
        ctx.status = 503;
        ctx.body = { error: e instanceof Error ? e.message : "dodo_api_base_url_invalid" };
        return;
      }
      // Calendar sync (26.12.2026): stale links of the boat are read first, so time sold elsewhere minutes ago
      // is closed before the payment check (prepareDodoCheckout refuses closed time). A link that cannot be
      // read does not stop the guest; the owner sees the link's error in his dashboard.
      const calendar = await refreshBeforeDecision(
        strapi.db.connection,
        await boatDocumentForRequest(strapi.db.connection, { bookingRequestId: Number(br.id) }),
        { now: new Date() }
      );
      if (calendar.warning) strapi.log.warn(`[calendar-sync] links not refreshed before payment of request ${br.id}`);
      try {
        const result = await strapi.db.connection.transaction(async (trx) => {
          const now = new Date();
          const prepared = await prepareDodoCheckout(trx, String(br.public_token || publicToken), now);
          if (prepared.kind === "reuse") return { ...prepared.checkout, request: prepared.request, reused: true };
          const paymentRowId = await reserveDodoPayment(trx, prepared.request, now);
          const lang = prepared.request.locale;
          const body = dodoCheckoutBody({
            request: prepared.request,
            paymentId: paymentRowId,
            productId: dodoCfg.productId,
            returnUrl: paymentPageUrl(siteUrl, lang, prepared.request.publicToken, true),
            cancelUrl: paymentPageUrl(siteUrl, lang, prepared.request.publicToken, false),
          });
          const timeoutMs = Number(process.env.DODO_CHECKOUT_TIMEOUT_MS || 15000);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 15000);
          let res: Response;
          try {
            res = await fetch(dodoBase + "/checkouts", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + dodoCfg.apiKey },
              body: JSON.stringify(body),
              signal: controller.signal,
            });
          } catch (e) {
            throw new FeePaymentRejection("dodo_checkout_request_failed", 502, { detail: e instanceof Error ? e.name : "fetch_failed" });
          } finally {
            clearTimeout(timer);
          }
          const data: any = await res.json().catch(() => null);
          const sessionId = String(data?.session_id || "").trim();
          const checkoutUrl = String(data?.checkout_url || "").trim();
          if (!res.ok || !sessionId || !checkoutUrl.startsWith("https://")) {
            strapi.log.warn(`[dodo] checkout refused status=${res.status} code=${String(data?.code || data?.error || "").slice(0, 80)}`);
            throw new FeePaymentRejection("dodo_checkout_failed", 502, { dodo_status: res.status });
          }
          await recordDodoCheckout(trx, paymentRowId, { sessionId, checkoutUrl });
          return {
            paymentId: paymentRowId,
            sessionId,
            checkoutUrl,
            amountCents: prepared.request.feeCents,
            currency: prepared.request.currency,
            request: prepared.request,
            reused: false,
          };
        });
        ctx.status = 200;
        ctx.body = {
          payment_id: result.paymentId,
          provider: "dodo",
          provider_intent_id: result.sessionId,
          session_id: result.sessionId,
          checkout_url: result.checkoutUrl,
          amount_cents: result.amountCents,
          currency: result.currency,
          status: "pending",
          booking_request_id: result.request.id,
          payment_due_at: result.request.paymentDueAt,
          hold_until: result.request.holdUntil,
          reused: result.reused,
          ...paymentPageContext(result.amountCents, result.currency),
        };
      } catch (e) {
        if (e instanceof FeePaymentRejection) {
          ctx.status = e.status;
          ctx.body = { error: e.code, ...e.extra };
          return;
        }
        throw e;
      }
      return;
    }

    const stripe = strapi.service("api::payment.payment").getStripeClient();

    const pi = await stripe.paymentIntents.create(
      {
        amount: amountCents,
        currency: currency.toLowerCase(),
        capture_method: "manual",
        automatic_payment_methods: { enabled: true, allow_redirects: "never" },
        metadata: {
          booking_request_id: String(br.id),
          boat_id: String(boatId),
          public_token: String(br.public_token || publicToken),
          amount_source: amountSource,
          owner_amount: ownerAmount != null && Number.isFinite(ownerAmount) ? String(ownerAmount) : "",
          marketplace_fee_amount: marketplaceFeeAmount != null && Number.isFinite(marketplaceFeeAmount) ? String(marketplaceFeeAmount) : "",
          customer_total_amount: customerTotalAmount != null && Number.isFinite(customerTotalAmount) ? String(customerTotalAmount) : "",
        },
      },
      { idempotencyKey: idk }
    );

    const metadata = {
      provider_status: pi.status,
      client_secret: pi.client_secret || null,
      public_token: br.public_token || publicToken,
      boat_id: boatId,
      amount_source: amountSource,
      owner_amount: ownerAmount != null && Number.isFinite(ownerAmount) ? ownerAmount : null,
      marketplace_fee_amount: marketplaceFeeAmount != null && Number.isFinite(marketplaceFeeAmount) ? marketplaceFeeAmount : null,
      customer_total_amount: customerTotalAmount != null && Number.isFinite(customerTotalAmount) ? customerTotalAmount : null,
    };

    let paymentId: any = null;

    try {
    const ins = await strapi.db.connection.raw(
      `
      insert into public.payments
        (provider, provider_intent_id, amount_cents, currency, status, booking_request_id, metadata, idempotency_key, created_at, updated_at)
      values
        (?, ?, ?, ?, 'created'::text, ?, ?::jsonb, ?, now(), now())
      on conflict (idempotency_key) where idempotency_key is not null
      do update set
        provider_intent_id = excluded.provider_intent_id,
        amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        status = excluded.status,
        booking_request_id = excluded.booking_request_id,
        metadata = excluded.metadata,
        updated_at = now()
      returning id
      `,
      [
        "stripe",
        pi.id,
        amountCents,
        currency.toUpperCase(),
        br.id,
        JSON.stringify(metadata),
        idk,
      ]
    );



      paymentId =
        (ins && (ins.rows?.[0]?.id || (Array.isArray(ins[0]) ? ins[0][0]?.id : null))) || null;
    } catch (e) {
      const err: any = e as any;

      // Race-safe: unique partial index on active stripe payments per booking_request
      if (err && (err.code === "23505" || String(err.constraint || "").includes("payments_one_active_per_booking_request_stripe"))) {
        // best-effort: cancel freshly created intent to avoid orphans (not fatal if fails)
        try { await stripe.paymentIntents.cancel(pi.id); } catch (_) {}

        const active1 = await findActivePayment();
        if (active1) {
          if (!amountCentsMatchesFee(active1.amount_cents, marketplaceFeeAmount)) {
            ctx.status = 409;
            ctx.body = {
              error: "payment_fee_mismatch",
              payment_id: active1.id,
              booking_request_id: active1.booking_request_id,
              payment_consistency: paymentSplitPayload({
                amount_cents: active1.amount_cents,
                currency: active1.currency,
                owner_amount: ownerAmount,
                marketplace_fee_amount: marketplaceFeeAmount,
                customer_total_amount: customerTotalAmount,
              }).payment_consistency,
            };
            return;
          }

          const meta1 = (active1.metadata as any) || {};
          ctx.set("X-Payments-Intent-Impl", "single_active_intent_v1");
          ctx.status = 200;
          ctx.body = {
            payment_id: active1.id,
            provider: active1.provider,
            provider_intent_id: active1.provider_intent_id,
            client_secret: meta1.client_secret || null,
            amount_cents: active1.amount_cents,
            currency: active1.currency,
            status: active1.status,
            booking_request_id: active1.booking_request_id,
            ...paymentPageContext(active1.amount_cents, active1.currency),
          };
          return;
        }
      }

      throw e;
    }

    ctx.status = 200;
    ctx.body = {
      payment_id: paymentId,
      provider: "stripe",
      provider_intent_id: pi.id,
      client_secret: pi.client_secret || null,
      amount_cents: amountCents,
      currency: currency.toUpperCase(),
      status: "created",
      booking_request_id: br.id,
      ...paymentPageContext(amountCents, currency),
    };
  },

  async webhook(ctx) {
        const cfg = strapi.config.get("payments") as any;

        const dodoSignature = getHeaderValue(ctx, ["webhook-signature"]);

        if (dodoSignature) {
          const dodoSecret = String(cfg?.dodo?.webhookSecret || "").trim();

          if (!dodoSecret) {
            ctx.status = 503;
            ctx.body = { error: "dodo_webhook_secret_missing" };
            return;
          }

          const verifiedDodoWebhook = verifyDodoWebhookSignature(ctx, dodoSecret);
          if (verifiedDodoWebhook.ok !== true) {
            ctx.status = 401;
            ctx.body = { error: verifiedDodoWebhook.error };
            return;
          }

          let body = ctx.request?.body || {};
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            try {
              body = JSON.parse(verifiedDodoWebhook.rawBody);
            } catch {
              ctx.status = 400;
              ctx.body = { error: "dodo_webhook_invalid_json" };
              return;
            }
          }
          // Stage 3 (ADR-0003 §7): stored once by webhook-id, then applied in one transaction with the slot,
          // the payment row and the request journal. Only payment.succeeded confirms a booking.
          const event = parseDodoEvent(getHeaderValue(ctx, ["webhook-id"]), body);
          let outcome;
          try {
            outcome = await strapi.db.connection.transaction((trx) => applyDodoEvent(trx, event, body, new Date()));
          } catch (e) {
            // Nothing was stored: Dodo retries the delivery.
            strapi.log.error(`[dodo] webhook ${event.type} failed: ${e instanceof Error ? e.message : String(e)}`);
            ctx.status = 500;
            ctx.body = { error: "dodo_webhook_processing_failed" };
            return;
          }
          const line = `[dodo] ${event.type || "?"} -> ${outcome.result}${outcome.detail ? ":" + outcome.detail : ""} request=${outcome.bookingRequestId ?? "-"}`;
          if (["orphan", "needs_review", "paid_conflict", "refund_failed"].includes(outcome.result)) strapi.log.warn(line);
          else strapi.log.info(line);
          // The e-mails this event queued (booking paid, conflict, refund) go out right away, after the answer to
          // Dodo, so a slow mail provider never delays the webhook. Whatever fails stays queued for the 10-minute run.
          const notifyRequestId = outcome.bookingRequestId;
          if (notifyRequestId) {
            setImmediate(() => {
              deliverBookingMessagesNow(strapi, notifyRequestId).catch(() => undefined);
            });
          }
          ctx.status = 200;
          ctx.body = { ok: true, provider: "dodo", result: outcome.result };
          return;
        }

        if (!(cfg && cfg.enabled)) {
            ctx.status = 503;
            ctx.body = { error: "payments_disabled" };
            return;
        }
        if (!cfg.stripe || !cfg.stripe.secretKey) {
            ctx.status = 503;
            ctx.body = { error: "stripe_secret_key_missing" };
            return;
        }
        if (!cfg.stripe.webhookSecret) {
            ctx.status = 503;
            ctx.body = { error: "stripe_webhook_secret_missing" };
            return;
        }

        const h_req = (ctx.req && ctx.req.headers) ? ctx.req.headers : {};
        const sig = String(h_req["stripe-signature"] || h_req["Stripe-Signature"] || "").trim();
        if (!sig) {
            ctx.status = 400;
            ctx.body = { error: "stripe_signature_missing" };
            return;
        }

        const sym = Symbol.for("unparsedBody");
        const b = (ctx.request && ctx.request.body) ? ctx.request.body : null;
        const raw1 = (b && b[sym]) ? b[sym] : null;
        const raw2 = (ctx.request && ctx.request.rawBody) ? ctx.request.rawBody : null;
        const raw3 = (ctx.req && ctx.req.rawBody) ? ctx.req.rawBody : null;
        const raw4 = (ctx.req && (typeof (ctx.req as any).body === "string" || Buffer.isBuffer((ctx.req as any).body))) ? (ctx.req as any).body : null;
        const raw5 = (typeof b === "string" || Buffer.isBuffer(b)) ? b : null;
        const raw = raw1 || raw2 || raw3 || raw4 || raw5;
        if (!raw) {
            ctx.status = 500;
            ctx.body = {
              error: "raw_body_missing",
              probe: {
                body_type: (b === null ? "null" : (Buffer.isBuffer(b) ? "buffer" : typeof b)),
                has_unparsedBody: !!(b && b[sym]),
                has_request_rawBody: !!(ctx.request && ctx.request.rawBody),
                has_req_rawBody: !!(ctx.req && ctx.req.rawBody),
                has_req_body: !!(ctx.req && ctx.req.body),
                has_body_as_string_or_buffer: !!raw5
              }
            };
            return;
        }


        const Stripe = require("stripe");
        const stripe = new Stripe(cfg.stripe.secretKey);
        let event;
        try {
            event = stripe.webhooks.constructEvent(raw, sig, cfg.stripe.webhookSecret);
        } catch (e) {
            ctx.status = 400;
            ctx.body = { error: "stripe_signature_invalid" };
            return;
        }

        const eventId = String((event && event.id) || "");
        if (!eventId) {
            ctx.status = 200;
            ctx.body = { ok: true, ignored: true, reason: "missing_event_id" };
            return;
        }

        const insEvt = await strapi.db.connection.raw(
          "insert into public.stripe_events (event_id, event_type, provider_intent_id, created_utc, payload) values (?, ?, ?, to_timestamp(?), ?::jsonb) on conflict (event_id) do nothing returning id",
          [eventId, String(event.type || ""), String(((event.data && event.data.object && event.data.object.id) || "")), Number(event.created || 0), JSON.stringify(event)]
        );
        const insEvtId = (insEvt && (insEvt.rows?.[0]?.id || (Array.isArray(insEvt[0]) ? insEvt[0][0]?.id : null))) || null;
        if (!insEvtId) {
            ctx.status = 200;
            ctx.body = { ok: true, replay: true, event_id: eventId, type: String(event.type || "") };
            return;
        }


        const t = String(event && event.type || "");
        const obj = event && event.data && event.data.object ? event.data.object : {};
        const intentId = String(obj.id || "");
        const providerStatus = String(obj.status || "");
        if (!intentId) {
            ctx.status = 200;
            ctx.body = { ok: true, ignored: true };
            return;
        }

        let newStatus = null;
        if (t === "payment_intent.amount_capturable_updated") newStatus = "authorized";
        else if (t === "payment_intent.succeeded") newStatus = "succeeded";
        else if (t === "payment_intent.payment_failed") newStatus = "failed";

        if (!newStatus) {
            ctx.status = 200;
            ctx.body = { ok: true, ignored: true, type: t };
            return;
        }

                const rank: Record<string, number> = {
          created: 10,
          processing: 50,
          authorized: 70,
          canceled: 80,
          failed: 90,
          succeeded: 100,
        };

        const cur0 = await strapi.db.connection.raw(
          "select status from public.payments where provider = 'stripe' and provider_intent_id = ? limit 1",
          [intentId]
        );
        const currentStatus = String((cur0 && (cur0.rows?.[0]?.status || (Array.isArray(cur0[0]) ? cur0[0][0]?.status : ""))) || "").trim();

        const curRank = rank[currentStatus] ?? 0;
        const newRank = rank[String(newStatus || "")] ?? 0;

        if (newRank >= curRank) {
await strapi.db.connection.raw(
  `update public.payments
     set status = ?,
         metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb,
         updated_at = now()
   where provider = 'stripe' and provider_intent_id = ?`,
  [newStatus, JSON.stringify({ provider_status: providerStatus, last_event_type: t }), intentId]
);

// Authorized/manual-capture flow:
// Stripe amount_capturable_updated means the customer authorized payment.
// At this point we must link the existing hold to the payment and wait for owner confirmation.
// No capture happens here.
if (newStatus === "authorized") {
  await strapi.db.connection.raw(
    `
    with p as (
      select
        booking_request_id,
        provider_intent_id,
        currency,
        amount_cents
      from public.payments
      where provider = 'stripe' and provider_intent_id = ?
      limit 1
    ),
    br as (
      select
        br.id as booking_request_id,
        br.status as br_status,
        br.start_datetime,
        br.end_datetime,
        l.boat_id
      from public.booking_requests br
      join public.booking_requests_boat_lnk l
        on l.booking_request_id = br.id
      where br.id = (select booking_request_id from p)
      limit 1
    ),
    b as (
      select bk.id
      from public.bookings bk
      join br on bk.boat_id = br.boat_id
      where bk.slot_start_utc = (br.start_datetime::timestamptz)
        and bk.slot_end_utc = (br.end_datetime::timestamptz)
        and bk.status = 'hold'
      order by bk.id desc
      limit 1
    ),
    upd_booking as (
      update public.bookings
         set status = 'paid_pending_owner',
             payment_intent_id = (select provider_intent_id from p),
             deposit_amount = (select coalesce(amount_cents, 0)::numeric / 100.0 from p),
             currency = (select coalesce(nullif(currency,''),'EUR') from p)
       where id = (select id from b)
       returning id
    ),
    upd_payment as (
      update public.payments
         set booking_id = coalesce(booking_id, (select id from upd_booking)),
             updated_at = now()
       where provider = 'stripe'
         and provider_intent_id = ?
       returning id
    )
    update public.booking_requests
       set status = 'paid_pending_owner',
           updated_at = now()
     where id = (select booking_request_id from p)
       and lower(coalesce(status,'')) in ('new','pending')
       and exists (select 1 from upd_booking)
    `,
    [intentId, intentId]
  );
}

// ADR-0001 enforcement (hybrid):
// - if payment succeeded AND PAYMENTS_ALLOW_BEFORE_OWNER_APPROVAL=true AND BR status in (new,pending)
//   -> set paid_pending_owner
// - else -> confirmed
const allowBeforeOwner = String(process.env.PAYMENTS_ALLOW_BEFORE_OWNER_APPROVAL || "").toLowerCase() === "true";
const desiredBrStatus = (newStatus === "succeeded") ? "succeeded" : null;

if (desiredBrStatus) {
// webhook-first: ensure booking exists + link payment->booking_id (idempotent, atomic via CTE)
try {
  await strapi.db.connection.raw(
    `
    with p as (
      select
        booking_request_id,
        provider_intent_id,
        currency,
        amount_cents
      from public.payments
      where provider = 'stripe' and provider_intent_id = ?
      limit 1
    ),
    br as (
      select
        br.id as booking_request_id,
        br.status as br_status,
        br.start_datetime,
        br.end_datetime,
        br.full_name,
        br.phone,
        br.email,
        l.boat_id
      from public.booking_requests br
      join public.booking_requests_boat_lnk l
        on l.booking_request_id = br.id
      where br.id = (select booking_request_id from p)
      limit 1
    ),
    ins as (
      insert into public.bookings
        (boat_id, slot_start_utc, slot_end_utc, status, payment_intent_id, deposit_amount, currency, customer_name, customer_phone, customer_email, created_at)
      select
        br.boat_id,
        (br.start_datetime::timestamptz),
        (br.end_datetime::timestamptz),
        (case
           when (?::boolean) and lower(coalesce(br.br_status,'')) in ('new','pending') then 'paid_pending_owner'::text
           else 'deposit_paid'::text
         end),
        p.provider_intent_id,
        (coalesce(p.amount_cents, 0)::numeric / 100.0),
        coalesce(nullif(p.currency,''),'EUR'),
        coalesce(br.full_name,''),
        coalesce(br.phone,''),
        coalesce(br.email,''),
        now()
      from br
      join p on true
      where br.boat_id is not null
        and br.start_datetime is not null
        and br.end_datetime is not null
      on conflict (boat_id, slot_start_utc, slot_end_utc)
        where (status = any (array['hold'::text,'deposit_paid'::text,'paid_pending_owner'::text,'confirmed'::text]))
      do nothing
      returning id
    ),
    b as (
      select id from ins
      union all
      select bk.id
      from public.bookings bk
      join br on bk.boat_id = br.boat_id
      where bk.slot_start_utc = (br.start_datetime::timestamptz)
        and bk.slot_end_utc   = (br.end_datetime::timestamptz)
        and bk.status in ('hold','deposit_paid','paid_pending_owner','confirmed')
      order by id desc
      limit 1
    )
    update public.payments
       set booking_id = coalesce(booking_id, (select id from b)),
           updated_at = now()
     where provider = 'stripe'
       and provider_intent_id = ?
    `,
    [intentId, allowBeforeOwner, intentId]
  );
} catch (e) {
  const code = String((e as any)?.code || "");
  const constraint = String((e as any)?.constraint || "");
  if (code === "23505" && constraint === "payments_uq_booking_stripe_succeeded") {
    // dedupe_23505_fallthrough_v1: do NOT throw; continue to booking_request sync below
  } else {
    throw e;
  }
}

await strapi.db.connection.raw(
  `update public.booking_requests
     set status = case
                    when (?::boolean)
                     and lower(coalesce(status,'')) in ('new','pending')
                    then 'paid_pending_owner'
                    else 'confirmed'
                  end,
         updated_at = now(),
         decided_at = case
                       when (not ((?::boolean) and lower(coalesce(status,'')) in ('new','pending')))
                        and decided_at is null
                       then now()
                       else decided_at
                     end
   where id = (
     select booking_request_id
       from public.payments
      where provider = 'stripe' and provider_intent_id = ?
      limit 1
   )
     and status is distinct from 'confirmed' and lower(coalesce(status,'')) <> 'declined' and exists (select 1 from public.payments p2 where p2.provider = 'stripe' and p2.provider_intent_id = ? and p2.status = 'succeeded')`,
  [allowBeforeOwner, allowBeforeOwner, intentId, intentId]
);
}

        }
        // else: ignore out-of-order downgrade

ctx.status = 200;
ctx.body = { ok: true, type: t, provider_intent_id: intentId, provider_status: providerStatus, status: newStatus };

    },

    async capture(ctx) {
    const cfg = strapi.config.get("payments") as any;
    if (!cfg?.enabled) {
      ctx.status = 503;
      ctx.body = { error: "payments_disabled" };
      return;
    }

    const expected = String(cfg?.adminToken || "");
    if (!expected) {
      ctx.status = 503;
      ctx.body = { error: "payments_admin_token_missing" };
      return;
    }

    const provided = String(
      (ctx.request && ctx.request.header && (ctx.request.header["x-admin-token"] || ctx.request.header["X-Admin-Token"])) || ""
    );
    if (!provided || !safeEqual(provided, expected)) {
      ctx.status = 401;
      ctx.body = { error: "payments_admin_unauthorized" };
      return;
    }

    const idk = String(
      ctx.request.headers["idempotency-key"] ||
        ctx.request.headers["x-idempotency-key"] ||
        ""
    ).trim();
    if (!idk) {
      ctx.status = 400;
      ctx.body = { error: "idempotency_key_required" };
      return;
    }

    const intentId = String(
      (ctx.request.body &&
        (ctx.request.body.provider_intent_id ||
          ctx.request.body.providerIntentId ||
          ctx.request.body.intent_id ||
          ctx.request.body.intentId)) ||
        ""
    ).trim();
    if (!intentId) {
      ctx.status = 400;
      ctx.body = { error: "provider_intent_id_required" };
      return;
    }

    const stripe = strapi.service("api::payment.payment").getStripeClient();
    const knex = strapi.db.connection;

    try {
      await knex.transaction(async (trx) => {
        await trx.raw("select pg_advisory_xact_lock(hashtext(?))", [String(intentId)]);

        const payment = await trx
          .select("id", "status", "booking_request_id", "currency", "amount_cents", "booking_id")
          .from("public.payments")
          .where({ provider: "stripe", provider_intent_id: intentId })
          .first()
          .forUpdate();

        if (!payment) {
          ctx.status = 404;
          ctx.body = { error: "payment_not_found", provider_intent_id: intentId };
          return;
        }

        
        // Sync provider status from Stripe so DB can progress to requires_capture.
        // This avoids relying on webhook coverage for intermediate states.
        let pi0;
        try {
          pi0 = await stripe.paymentIntents.retrieve(intentId);
        } catch (e) {
          ctx.status = 502;
          ctx.body = { error: "stripe_retrieve_failed", provider_intent_id: intentId, message: String((e && e.message) || "unknown") };
          return;
        }

        const providerStatus0 = String((pi0 && pi0.status) || "");

        // recovery_v1: if provider already reached terminal state, sync DB to avoid 409 after partial failures
        const mapProviderToDbStatus = (ps: string) => {
          if (ps === "succeeded") return "succeeded";
          if (ps === "canceled") return "canceled";
          return null;
        };

        // capture_terminal_guard_v1
        const rankCapture: Record<string, number> = {
          created: 10,
          processing: 50,
          requires_capture: 70,
          authorized: 80,
          canceled: 90,
          failed: 95,
          succeeded: 100,
        };

        const curSt0 = String((payment && (payment as any).status) || "").toLowerCase();
        const terminal0 = mapProviderToDbStatus(providerStatus0);

        if (terminal0) {
          const curRank0 = rankCapture[curSt0] ?? 0;
          const newRank0 = rankCapture[String(terminal0 || "")] ?? 0;

          if (newRank0 >= curRank0) {
            await trx.raw(
              "update public.payments set status = ?, updated_at = now() where provider = 'stripe' and provider_intent_id = ? and status not in ('succeeded','canceled')",
              [terminal0, intentId]
            );
          }
        }

await trx.raw(
          "update public.payments set metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now() where provider = 'stripe' and provider_intent_id = ?",
          [JSON.stringify({ provider_status: providerStatus0, last_action: "capture_sync_status" }), intentId]
        );

        // If Stripe already moved to requires_capture, reflect it in DB so capture is allowed.
        const dbSt0 = String(payment.status || "").toLowerCase();
        if (providerStatus0 === "requires_capture" && dbSt0 !== "requires_capture") {
          await trx.raw(
            "update public.payments set status = 'requires_capture', updated_at = now() where provider = 'stripe' and provider_intent_id = ? and status not in ('succeeded','canceled')",
            [intentId]
          );
        }

        const st =
          (providerStatus0 === "succeeded") ? "succeeded" :
          (providerStatus0 === "requires_capture") ? "requires_capture" :
          (providerStatus0 === "canceled") ? "canceled" :
          dbSt0;

        // ensureBookingV1: create booking + link payment->booking (covers idempotent succeeded path too)
        const ensureBookingV1 = async () => {
        const allowBeforeOwner = String(process.env.PAYMENTS_ALLOW_BEFORE_OWNER_APPROVAL || "").toLowerCase() === "true";


          if (payment && (payment as any).booking_id) return;

          const brId = payment ? (payment as any).booking_request_id : null;
          if (!brId) return;

          const rbr = await trx.raw(
            `
            select
              br.id as booking_request_id,
                br.status as br_status,
              br.start_datetime,
              br.end_datetime,
              br.full_name,
              br.phone,
              br.email,
              l.boat_id,
              coalesce(b.instant_booking,false) as instant_booking
            from public.booking_requests br
            join public.booking_requests_boat_lnk l
              on l.booking_request_id = br.id
            left join public.boats b
              on b.id = l.boat_id
            where br.id = ?
            limit 1
            `,
            [brId]
          );

          const brRow =
            (rbr &&
              ((rbr.rows && rbr.rows[0]) ||
                (Array.isArray(rbr[0]) ? rbr[0][0] : rbr[0]))) as any;

          const brSt = String((brRow && ((brRow.br_status !== undefined ? brRow.br_status : brRow.status))) || "").toLowerCase();
            const isInstantBooking = Boolean(brRow?.instant_booking);
            const shouldPendingOwner = !isInstantBooking && allowBeforeOwner && (brSt === "new" || brSt === "pending");
            const boatId = brRow && brRow.boat_id != null ? Number(brRow.boat_id) : null;
          const startDt = brRow ? brRow.start_datetime : null;
          const endDt = brRow ? brRow.end_datetime : null;

          const toIso = (v: any) => {
            try {
              const d = (v instanceof Date) ? v : new Date(v);
              if (!d || isNaN(d.getTime())) return null;
              return d.toISOString();
            } catch {
              return null;
            }
          };

          const startIso = toIso(startDt);
          const endIso = toIso(endDt);

          if (!(boatId && startIso && endIso)) return;

          const depAmount =
            payment && (payment as any).amount_cents != null
              ? Number((payment as any).amount_cents) / 100.0
              : Number(((pi0 as any).amount || 0)) / 100.0;

          const cur = String((payment && (payment as any).currency) || "EUR");

          const insB = await trx.raw(
            `
            insert into public.bookings
              (boat_id, slot_start_utc, slot_end_utc, status, payment_intent_id, deposit_amount, currency, customer_name, customer_phone, customer_email, created_at)
            values
              (?, (?::timestamptz), (?::timestamptz), (case when (?::boolean) then 'paid_pending_owner'::text else 'deposit_paid'::text end), ?, ?, ?, ?, ?, ?, now())
            on conflict (boat_id, slot_start_utc, slot_end_utc)
              where (status = any (array['hold'::text,'deposit_paid'::text,'paid_pending_owner'::text,'confirmed'::text]))
            do nothing
            returning id
            `,
            [
              boatId,
              String(startIso),
              String(endIso),
              shouldPendingOwner,
              intentId,
              depAmount,
              cur,
              String(brRow.full_name || ""),
              String(brRow.phone || ""),
              String(brRow.email || ""),
            ]
          );

          let bookingId: any =
            (insB && (insB.rows?.[0]?.id || (Array.isArray(insB[0]) ? insB[0][0]?.id : null))) || null;

          if (!bookingId) {
            const selB = await trx.raw(
              `
              select id
              from public.bookings
              where boat_id = ?
                and slot_start_utc = (?::timestamptz)
                and slot_end_utc   = (?::timestamptz)
                and status in ('hold','deposit_paid','paid_pending_owner','confirmed')
              order by id desc
              limit 1
              `,
              [boatId, String(startIso), String(endIso)]
            );

            bookingId =
              (selB && (selB.rows?.[0]?.id || (Array.isArray(selB[0]) ? selB[0][0]?.id : null))) || null;
          }

          if (bookingId) {
            await trx.raw(
              `
              update public.payments
                 set booking_id = coalesce(booking_id, ?),
                     updated_at = now()
               where provider = 'stripe'
                 and provider_intent_id = ?
              `,
              [bookingId, intentId]
            );

            await trx.raw(
              `
              update public.booking_requests
                 set status = case
                                when (?::boolean)
                                 and lower(coalesce(status,'')) in ('new','pending')
                                then 'paid_pending_owner'
                                else 'confirmed'
                              end,
                     updated_at = now(),
                     decided_at = case
                                   when (not ((?::boolean) and lower(coalesce(status,'')) in ('new','pending')))
                                    and decided_at is null
                                   then now()
                                   else decided_at
                                 end
               where id = ?
                 and status is distinct from 'confirmed'
                 and exists (
                   select 1 from public.payments p2
                   where p2.provider = 'stripe'
                     and p2.provider_intent_id = ?
                     and p2.status = 'succeeded'
                 )
              `,
              [allowBeforeOwner, allowBeforeOwner, brId, intentId]
            );
          }
        };


        if (st === "succeeded") {
          // webhook-first: booking/BR finalization is done by webhook (or reconcile), not by capture()
          ctx.status = 200;
          ctx.body = {
            ok: true,
            idempotent: true,
            provider_intent_id: intentId,
            status: "succeeded",
            payment_id: payment.id,
            booking_request_id: payment.booking_request_id || null,
            finalization: "webhook",
          };
          return;
        }

        if (st !== "requires_capture" && st !== "processing") {
          ctx.status = 409;
          ctx.body = { error: "payment_not_capturable", status: payment.status, provider_intent_id: intentId };
          return;
        }

        await trx.raw(
          "update public.payments set status = 'processing', metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now() where provider = 'stripe' and provider_intent_id = ? and status not in ('succeeded','canceled')",
          [
            JSON.stringify({
              capture_requested_at: new Date().toISOString(),
              capture_idempotency_key: idk,
              last_action: "capture_api",
            }),
            intentId,
          ]
        );

        let pi;
        try {
          pi = await stripe.paymentIntents.capture(intentId, {}, { idempotencyKey: "capture:" + intentId + ":" + idk });
        } catch (e) {
          const msg = String((e && (e.message || (e.raw && e.raw.message))) || "").toLowerCase();
          const code = String((e && (e.code || (e.raw && e.raw.code))) || "").toLowerCase();
          const maybeAlready = msg.includes("already") || code.includes("payment_intent_unexpected_state");
          if (maybeAlready) {
            pi = await stripe.paymentIntents.retrieve(intentId);
          } else {
            throw e;
          }
        }

        const providerStatus = String((pi && pi.status) || "");

        // capture must not downgrade status to 'failed' (webhook is the source of truth for terminal failures)
        if (providerStatus === "requires_payment_method" || providerStatus === "payment_failed") {
          await trx.raw(
            "update public.payments set metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now() where provider = 'stripe' and provider_intent_id = ?",
            [
              JSON.stringify({
                provider_status: providerStatus,
                capture_completed_at: new Date().toISOString(),
                last_action: "capture_api_not_capturable",
              }),
              intentId,
            ]
          );

          ctx.status = 409;
          ctx.body = {
            error: "payment_not_capturable_provider_state",
            provider_intent_id: intentId,
            provider_status: providerStatus,
          };
          return;
        }

        let newStatus = "processing";
        if (providerStatus === "succeeded") newStatus = "succeeded";
        if (providerStatus === "canceled") newStatus = "canceled";

        await trx.raw(
          "update public.payments set status = ?, metadata = coalesce(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now() where provider = 'stripe' and provider_intent_id = ? and status not in ('succeeded','canceled')",
          [
            newStatus,
            JSON.stringify({
              provider_status: providerStatus,
              capture_completed_at: new Date().toISOString(),
              last_action: "capture_api_done",
            }),
            intentId,
          ]
        );

        if (newStatus === "succeeded") {
          await ensureBookingV1();
        }

        ctx.status = 200;
        ctx.body = {
          ok: true,
          provider_intent_id: intentId,
          provider_status: providerStatus,
          status: newStatus,
          payment_id: payment.id,
          booking_request_id: payment.booking_request_id || null,
        };
      });
    } catch (e) {
      ctx.status = 502;
      ctx.body = {
        error: "stripe_capture_failed",
        provider_intent_id: intentId,
        message: String((e && e.message) || "unknown"),
      };
      return;
    }
  },
};
