"use strict";

/**
 * Free notification stage, layer 2 (decision 23.12.2026): push notifications from the website to the owner's
 * phone or computer (Web Push, VAPID). No third-party messaging provider and no cost.
 *
 *  - owner_push_subscriptions: one row per browser/device the owner switched notifications on in the owner
 *    account. Subscriptions that the push service reports as gone are disabled, not deleted.
 *  - booking_trip_messages.kind gains owner_push_new_request, owner_push_trip, owner_push_guest_cancelled:
 *    pushes go through the same outbox (queued once, retried, logged) as the e-mails.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.owner_push_subscriptions (
        id bigserial PRIMARY KEY,
        user_id integer NOT NULL REFERENCES public.up_users(id) ON DELETE CASCADE,
        endpoint text NOT NULL UNIQUE CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
        p256dh text NOT NULL CHECK (length(p256dh) BETWEEN 20 AND 200),
        auth text NOT NULL CHECK (length(auth) BETWEEN 8 AND 100),
        lang text CHECK (lang IN ('en', 'ru', 'me')),
        user_agent text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        last_success_at timestamptz,
        failure_count integer NOT NULL DEFAULT 0,
        disabled_at timestamptz
      );
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS owner_push_subscriptions_user_active_idx
        ON public.owner_push_subscriptions (user_id) WHERE disabled_at IS NULL;
    `);
    await knex.raw(`
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v2;
      ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v3;
      ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v3 CHECK (kind IN (
        'owner_request', 'guest_request',
        'admin_owner_problem', 'admin_owner_silence',
        'admin_guest_cancelled', 'owner_guest_cancelled',
        'admin_owner_not_opened',
        'owner_push_new_request', 'owner_push_trip', 'owner_push_guest_cancelled'
      ));
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
