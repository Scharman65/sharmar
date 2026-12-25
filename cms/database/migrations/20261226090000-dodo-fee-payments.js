'use strict';

/**
 * Stage 3 — the Sharmar fee paid through Dodo (openspec/changes/stage-3-dodo-payments, ADR-0003 §7–§8).
 *
 * - payments: at most one successful payment per booking request, at most one open Dodo checkout per request;
 * - dodo_webhook_events: what was done with each event (result, request), for the admin and for replays;
 * - booking_trip_messages kinds for the e-mails after payment: guest and owner get each other's contacts,
 *   the owner a push; a payment that cannot be honoured (time taken, wrong amount, request no longer open)
 *   tells the guest the fee will be returned and alerts the admin; disputes alert the admin.
 *
 * Additive and safe to run twice. Refuses to add the unique index when the data already breaks it.
 */
module.exports = {
  async up(knex) {
    const hasPayments = await knex.schema.hasTable('payments');
    if (hasPayments) {
      const dup = await knex.raw(`
        SELECT booking_request_id FROM public.payments
        WHERE status = 'succeeded' AND booking_request_id IS NOT NULL
        GROUP BY booking_request_id HAVING count(*) > 1 LIMIT 1
      `);
      if ((dup.rows || []).length) {
        throw new Error(`payments: request ${dup.rows[0].booking_request_id} has two successful payments; fix the data first`);
      }
      await knex.raw(`
        CREATE UNIQUE INDEX IF NOT EXISTS payments_one_succeeded_per_request
          ON public.payments (booking_request_id)
          WHERE status = 'succeeded' AND booking_request_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS payments_one_open_dodo_checkout_per_request
          ON public.payments (booking_request_id)
          WHERE provider = 'dodo' AND status = 'pending' AND booking_request_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS payments_dodo_payment_id_idx
          ON public.payments ((metadata->>'payment_id'))
          WHERE provider = 'dodo';
      `);
    }

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.dodo_webhook_events (
        id bigserial PRIMARY KEY,
        webhook_id text NOT NULL UNIQUE,
        event_type text,
        provider_intent_id text,
        received_at timestamptz NOT NULL DEFAULT now(),
        payload jsonb
      );
      ALTER TABLE public.dodo_webhook_events
        ADD COLUMN IF NOT EXISTS result text,
        ADD COLUMN IF NOT EXISTS booking_request_id integer;
    `);

    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v6;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v7;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v7 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened',
        'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled',
        'guest_admin_cancelled', 'owner_admin_cancelled', 'owner_push_admin_cancelled',
        'guest_owner_expired', 'guest_payment_expired',
        'guest_review_invite',
        'guest_booking_paid', 'owner_booking_paid', 'owner_push_booking_paid',
        'guest_paid_conflict', 'admin_paid_conflict', 'admin_payment_review', 'admin_payment_dispute'
      ));
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
