'use strict';

/**
 * Admin "Requests and bookings" section (decisions 23.12.2026): when the admin cancels a request or a
 * booking, the guest and the owner are told through the same outbox as the pre-trip e-mails
 * (booking_trip_messages: one row per kind, retried, never sent twice).
 *
 * New kinds: guest_admin_cancelled, owner_admin_cancelled, owner_push_admin_cancelled.
 * Admin actions themselves are journaled in booking_request_events (actor 'admin'); no new tables.
 * Additive and safe to run twice.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v3;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v4;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v4 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened',
        'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled',
        'guest_admin_cancelled', 'owner_admin_cancelled', 'owner_push_admin_cancelled'
      ));
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS booking_request_events_admin_contact_idx
        ON public.booking_request_events (booking_request_id, created_at)
        WHERE reason = 'admin_contacted_owner';
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
