'use strict';

/**
 * Calendar sync (26.12.2026): busy time from the owner's other calendars (Google/Apple, other boat platforms)
 * becomes closed time, so a boat is not rented twice.
 *
 * - boat_calendar_feeds: iCal links added for a boat (by its document) and the result of the last sync.
 * - boat_blackouts: rows with closed_by = 'calendar' come from a feed (source_feed_id) and are replaced on every
 *   sync; nobody removes them by hand. get_boat_availability() and hold_booking() already treat every
 *   boat_blackouts row as busy, so no function changes.
 * - boat_calendar_conflicts: an outside booking that lands on a live Sharmar booking (the Sharmar booking stays;
 *   the owner and the admin are told).
 * - boat_calendar_exports: the secret link other platforms read Sharmar's busy time from. Kept as is (not a hash):
 *   the owner copies it again whenever he adds another platform, and it shows busy time only, no guest data.
 * - booking_trip_messages.kind gains owner_calendar_conflict / admin_calendar_conflict (once per request).
 *
 * Additive and safe to run twice.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.boat_calendar_feeds (
        id serial PRIMARY KEY,
        boat_document_id varchar(255) NOT NULL,
        url text NOT NULL,
        url_sha256 text NOT NULL,
        label text NOT NULL DEFAULT '',
        created_by text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_attempt_at timestamptz,
        last_synced_at timestamptz,
        last_status text NOT NULL DEFAULT 'new',
        last_error_code text,
        events_count integer NOT NULL DEFAULT 0,
        warning_codes text[] NOT NULL DEFAULT '{}',
        CONSTRAINT boat_calendar_feeds_created_by_check CHECK (created_by IN ('owner', 'admin')),
        CONSTRAINT boat_calendar_feeds_status_check CHECK (last_status IN ('new', 'ok', 'error')),
        CONSTRAINT boat_calendar_feeds_url_unique UNIQUE (boat_document_id, url_sha256)
      );
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS boat_calendar_feeds_due_idx ON public.boat_calendar_feeds (last_attempt_at NULLS FIRST);
      CREATE INDEX IF NOT EXISTS boat_calendar_feeds_boat_idx ON public.boat_calendar_feeds (boat_document_id);
    `);

    await knex.raw(`
      ALTER TABLE public.boat_blackouts
        ADD COLUMN IF NOT EXISTS source_feed_id integer REFERENCES public.boat_calendar_feeds(id) ON DELETE CASCADE;
      ALTER TABLE public.boat_blackouts ADD COLUMN IF NOT EXISTS external_uid text;
      CREATE INDEX IF NOT EXISTS boat_blackouts_source_feed_idx
        ON public.boat_blackouts (source_feed_id) WHERE source_feed_id IS NOT NULL;
    `);
    await knex.raw(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'boat_blackouts_closed_by_check'
            AND pg_get_constraintdef(oid) NOT LIKE '%calendar%'
        ) THEN
          ALTER TABLE public.boat_blackouts DROP CONSTRAINT boat_blackouts_closed_by_check;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'boat_blackouts_closed_by_check') THEN
          ALTER TABLE public.boat_blackouts
            ADD CONSTRAINT boat_blackouts_closed_by_check CHECK (closed_by IN ('owner', 'admin', 'calendar'));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'boat_blackouts_calendar_source_check') THEN
          ALTER TABLE public.boat_blackouts
            ADD CONSTRAINT boat_blackouts_calendar_source_check
            CHECK ((closed_by = 'calendar') = (source_feed_id IS NOT NULL));
        END IF;
      END $$;
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.boat_calendar_conflicts (
        id serial PRIMARY KEY,
        feed_id integer NOT NULL REFERENCES public.boat_calendar_feeds(id) ON DELETE CASCADE,
        booking_id integer NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
        external_uid text NOT NULL,
        start_utc timestamptz NOT NULL,
        end_utc timestamptz NOT NULL,
        detected_at timestamptz NOT NULL DEFAULT now(),
        notified_at timestamptz,
        resolved_at timestamptz,
        CONSTRAINT boat_calendar_conflicts_unique UNIQUE (feed_id, booking_id, external_uid)
      );
      CREATE INDEX IF NOT EXISTS boat_calendar_conflicts_open_idx
        ON public.boat_calendar_conflicts (feed_id) WHERE resolved_at IS NULL;
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.boat_calendar_exports (
        boat_document_id varchar(255) PRIMARY KEY,
        token text NOT NULL UNIQUE,
        created_by text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT boat_calendar_exports_created_by_check CHECK (created_by IN ('owner', 'admin'))
      );
    `);

    // Same list as booking_trip_messages_kind_v7 (20261226090000) plus the two calendar conflict messages.
    // The deploy refuses to run this before 20261226090000 is recorded, so v7 never comes back over v8.
    await knex.raw(`
      DO $$
      BEGIN
        IF to_regclass('public.booking_trip_messages') IS NOT NULL THEN
          ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v7;
          ALTER TABLE public.booking_trip_messages DROP CONSTRAINT IF EXISTS booking_trip_messages_kind_v8;
          ALTER TABLE public.booking_trip_messages ADD CONSTRAINT booking_trip_messages_kind_v8 CHECK (kind IN (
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
            'owner_calendar_conflict', 'admin_calendar_conflict'
          ));
        END IF;
      END $$;
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
