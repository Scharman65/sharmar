'use strict';

/**
 * Deadlines that pass on their own (24.12.2026, ADR-0003 §11): when the owner does not answer in time or the
 * guest does not pay in time, the guest gets an e-mail that the time was released.
 *
 * - booking_trip_messages: new kinds guest_owner_expired and guest_payment_expired (same outbox, one message
 *   per kind and request, retried, never sent twice).
 * - booking_lifecycle_settings.guest_expiry_notices_since: only requests that expire after this moment are
 *   notified, so the first run does not write to guests about old requests.
 *
 * Additive and safe to run twice (the moment is set once and never moved).
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v4;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v5;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v5 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened',
        'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled',
        'guest_admin_cancelled', 'owner_admin_cancelled', 'owner_push_admin_cancelled',
        'guest_owner_expired', 'guest_payment_expired'
      ));
    `);
    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value)
      VALUES ('guest_expiry_notices_since', to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
      ON CONFLICT (key) DO NOTHING;
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS booking_request_events_expiry_idx
        ON public.booking_request_events (created_at)
        WHERE actor = 'system' AND to_status IN ('owner_expired', 'payment_expired');
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
