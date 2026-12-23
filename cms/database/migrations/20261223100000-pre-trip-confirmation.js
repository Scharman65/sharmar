"use strict";

/**
 * Pre-trip confirmation (decision D6 of 20.12.2026 and the five details approved 23.12.2026).
 *
 * Shortly before a paid trip the owner is asked to confirm that the trip goes ahead, and the guest
 * is asked to confirm that they are coming (or to cancel).
 *
 * booking_trip_confirmations: one row per paid booking request that entered the window.
 *   Separate one-time links for owner and guest, stored only as sha256 hashes; the answers.
 * booking_trip_messages: an outbox. Every e-mail of this flow is one row with a unique
 *   (booking_request_id, kind), so it is queued once, retried on failure and never sent twice
 *   after a recorded success.
 *
 * Timing lives in booking_lifecycle_settings:
 *   pre_trip_confirmation_hours (24): ask this long before the start, or at once if paid later;
 *   pre_trip_owner_alert_hours (6): alert the admin if the owner has not answered by then.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value) VALUES
        ('pre_trip_confirmation_hours', '24'::jsonb),
        ('pre_trip_owner_alert_hours', '6'::jsonb)
      ON CONFLICT (key) DO NOTHING;
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.booking_trip_confirmations (
        booking_request_id integer PRIMARY KEY
          REFERENCES public.booking_requests(id) ON DELETE CASCADE,
        trip_start_utc timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        owner_token_hash text UNIQUE,
        guest_token_hash text UNIQUE,
        owner_response text CHECK (owner_response IN ('confirmed', 'problem')),
        owner_responded_at timestamptz,
        owner_problem_note text,
        guest_response text CHECK (guest_response IN ('confirmed', 'cancelled')),
        guest_responded_at timestamptz,
        CONSTRAINT booking_trip_confirmations_problem_note_v1
          CHECK (owner_response IS DISTINCT FROM 'problem'
                 OR length(btrim(coalesce(owner_problem_note, ''))) BETWEEN 1 AND 1000)
      );
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.booking_trip_messages (
        id bigserial PRIMARY KEY,
        booking_request_id integer NOT NULL
          REFERENCES public.booking_requests(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN (
          'owner_request', 'guest_request',
          'admin_owner_problem', 'admin_owner_silence',
          'admin_guest_cancelled', 'owner_guest_cancelled'
        )),
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'sent', 'no_address', 'skipped', 'failed')),
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_attempt_at timestamptz,
        sent_at timestamptz,
        CONSTRAINT booking_trip_messages_once_v1 UNIQUE (booking_request_id, kind)
      );
    `);

    await knex.raw(`
      CREATE INDEX IF NOT EXISTS booking_trip_messages_pending_idx
        ON public.booking_trip_messages (id) WHERE status = 'pending';
    `);
  },

  async down() {
    // Intentionally irreversible: answers and sent messages are part of the booking history.
  },
};
