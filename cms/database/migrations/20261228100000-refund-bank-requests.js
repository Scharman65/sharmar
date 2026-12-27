'use strict';

/**
 * Fee refund to a bank account (decisions 27.12.2026, cancellation policy variant B): when the fee cannot go
 * back through Dodo (more than 30 days after the payment, or Dodo refused), ORNOVA WELLNESS DOO transfers it to
 * the guest's IBAN, which is asked for only through a secure form.
 *
 * - refund_bank_requests: one row per link the admin sends. The link is "<id>.<HMAC of id and nonce>", so the
 *   table holds no usable link. The guest can use it once, within 7 days.
 * - holder_enc / iban_enc: AES-256-GCM with REFUND_BANK_KEY (never stored in the database); iban_last4 is kept
 *   in the clear to tell accounts apart. Both encrypted fields are erased 30 days after "transfer done"
 *   (purge_after), or at once when the link is replaced or cancelled.
 * - booking_trip_messages.kind gains guest_refund_bank_request, admin_refund_bank_submitted,
 *   guest_refund_bank_paid.
 *
 * Additive and safe to run twice.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.refund_bank_requests (
        id serial PRIMARY KEY,
        booking_request_id integer NOT NULL REFERENCES public.booking_requests(id) ON DELETE CASCADE,
        nonce text NOT NULL,
        status text NOT NULL DEFAULT 'requested',
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        submitted_at timestamptz,
        paid_at timestamptz,
        cancelled_at timestamptz,
        purge_after timestamptz,
        purged_at timestamptz,
        holder_enc text,
        iban_enc text,
        iban_last4 text,
        iban_country text,
        revealed_count integer NOT NULL DEFAULT 0,
        CONSTRAINT refund_bank_requests_status_check CHECK (status IN ('requested', 'submitted', 'paid', 'cancelled')),
        CONSTRAINT refund_bank_requests_data_check CHECK (
          (holder_enc IS NULL) = (iban_enc IS NULL)
          AND (status <> 'requested' OR iban_enc IS NULL)
        )
      );
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS refund_bank_requests_booking_idx ON public.refund_bank_requests (booking_request_id, id DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS refund_bank_requests_one_open_idx
        ON public.refund_bank_requests (booking_request_id) WHERE status IN ('requested', 'submitted');
      CREATE INDEX IF NOT EXISTS refund_bank_requests_purge_idx
        ON public.refund_bank_requests (purge_after) WHERE iban_enc IS NOT NULL;
    `);

    // Same list as booking_trip_messages_kind_v8 (20261226130000) plus the three bank refund messages.
    // The deploy refuses to run this before 20261226130000 is recorded, so v8 never comes back over v9.
    await knex.raw(`
      DO $$
      BEGIN
        IF to_regclass('public.booking_trip_messages') IS NOT NULL THEN
          ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v8;
          ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v9;
          ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v9 CHECK (kind IN (
            'owner_request', 'guest_request',
            'admin_owner_problem', 'admin_owner_silence',
            'admin_guest_cancelled', 'owner_guest_cancelled',
            'admin_owner_not_opened',
            'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled',
            'guest_admin_cancelled', 'owner_admin_cancelled', 'owner_push_admin_cancelled',
            'guest_owner_expired', 'guest_payment_expired',
            'guest_review_invite',
            'guest_booking_paid', 'owner_booking_paid', 'owner_push_booking_paid',
            'guest_paid_conflict', 'admin_paid_conflict', 'admin_payment_review', 'admin_payment_dispute',
            'owner_calendar_conflict', 'admin_calendar_conflict',
            'guest_refund_bank_request', 'admin_refund_bank_submitted', 'guest_refund_bank_paid'
          ));
        END IF;
      END $$;
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
