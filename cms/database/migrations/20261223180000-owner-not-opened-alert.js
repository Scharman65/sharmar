"use strict";

/**
 * Free notification safety net (decision 23.12.2026): until there are ~50 paid bookings, owners get e-mail only;
 * if an owner has not opened a new request soon enough, the admin gets one alert with WhatsApp / Viber / call
 * links and contacts the owner by hand.
 *
 *  - booking_lifecycle_settings.owner_not_opened_alert_minutes (30): alert after this long, or after a quarter
 *    of the owner's answer window if that is shorter;
 *  - booking_trip_messages.kind gains 'admin_owner_not_opened' (one alert per request, same outbox and retries).
 *
 * "Opened" = booking_requests.viewed_at, set when the owner opens the secret owner link.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value)
      VALUES ('owner_not_opened_alert_minutes', '30'::jsonb)
      ON CONFLICT (key) DO NOTHING;
    `);

    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_check;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v2;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v2 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened'
      ));
    `);
  },

  async down() {
    // Intentionally irreversible: sent alerts are part of the booking history.
  },
};
