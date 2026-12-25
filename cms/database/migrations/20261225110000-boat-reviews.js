'use strict';

/**
 * Guest reviews (stage E, decisions 23.12.2026): only after a trip that took place (fee paid, trip over), a link
 * in an e-mail to the guest, rating 1–5 and a text, published at once, the admin can hide it, the owner can
 * answer once, the average rating shows in the catalogue. No per-criteria ratings, no rating of the guest.
 *
 * - boat_reviews: one review per booking request;
 * - booking_trip_messages kind guest_review_invite (same outbox: one per request, retried, never twice);
 * - booking_lifecycle_settings.review_invites_since: only trips that end after it get an invitation.
 *
 * Additive and safe to run twice.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.boat_reviews (
        id bigserial PRIMARY KEY,
        booking_request_id integer NOT NULL UNIQUE REFERENCES public.booking_requests (id) ON DELETE CASCADE,
        boat_document_id text NOT NULL,
        rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
        body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
        guest_name text,
        guest_locale text,
        created_at timestamptz NOT NULL DEFAULT now(),
        hidden_at timestamptz,
        hidden_reason text,
        owner_reply text CHECK (owner_reply IS NULL OR char_length(owner_reply) <= 1000),
        owner_replied_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS boat_reviews_boat_idx ON public.boat_reviews (boat_document_id, created_at DESC);
    `);
    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v5;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v6;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v6 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened',
        'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled',
        'guest_admin_cancelled', 'owner_admin_cancelled', 'owner_push_admin_cancelled',
        'guest_owner_expired', 'guest_payment_expired',
        'guest_review_invite'
      ));
    `);
    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value)
      VALUES ('review_invites_since', to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
      ON CONFLICT (key) DO NOTHING;
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
