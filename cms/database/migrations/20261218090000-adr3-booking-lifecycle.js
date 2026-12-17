"use strict";

/**
 * ADR-0003 stage 2: booking lifecycle foundations. Additive and idempotent.
 *
 * - booking_timing_rules / booking_lifecycle_settings: deadlines and holds are data, not code (ADR-0003 §6).
 * - bookings.booking_request_id: a slot (hold/confirmed) belongs to exactly one booking request.
 * - booking_request_events: every status transition is journaled (ADR-0003 §5.4.6).
 * - expire_booking_lifecycle(): owner/payment deadlines -> owner_expired / payment_expired, slot released.
 * - hold_booking(): serialized per boat document, so two locale rows of one boat cannot be held twice;
 *   naive UTC slot bounds are converted explicitly, so the result no longer depends on the session TimeZone.
 *
 * New booking_requests columns (booking_mode, owner_response_due_at, payment_due_at,
 * cancellation_policy_version, cancellation_reason) are declared in the Strapi schema and created by Strapi.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.booking_timing_rules (
        id serial PRIMARY KEY,
        min_hours_before_start numeric NOT NULL CHECK (min_hours_before_start >= 0),
        max_hours_before_start numeric CHECK (max_hours_before_start IS NULL OR max_hours_before_start > min_hours_before_start),
        owner_response_hours numeric CHECK (owner_response_hours IS NULL OR owner_response_hours > 0),
        payment_window_hours numeric CHECK (payment_window_hours IS NULL OR payment_window_hours > 0),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT booking_timing_rules_min_uniq UNIQUE (min_hours_before_start)
      );
    `);

    // ADR-0003 §6 starting values. Existing rows (edited by an admin) are never overwritten.
    await knex.raw(`
      INSERT INTO public.booking_timing_rules
        (min_hours_before_start, max_hours_before_start, owner_response_hours, payment_window_hours)
      VALUES
        (168, NULL, 48, 12),
        (72,  168,  24, 12),
        (48,  72,   12, 12),
        (24,  48,   6,  12),
        (6,   24,   2,  1),
        (0,   6,    NULL, 1)
      ON CONFLICT (min_hours_before_start) DO NOTHING;
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.booking_lifecycle_settings (
        key text PRIMARY KEY,
        value jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value) VALUES
        ('instant_hold_minutes', '15'::jsonb),
        ('checkout_hold_minutes', '30'::jsonb),
        ('payment_cutoff_hours_before_start', '2'::jsonb),
        ('request_mode_min_hours_before_start', '6'::jsonb),
        ('cancellation_policy_version', '"B-2026-12-17"'::jsonb)
      ON CONFLICT (key) DO NOTHING;
    `);

    await knex.raw(`
      ALTER TABLE public.bookings
        ADD COLUMN IF NOT EXISTS booking_request_id integer;
    `);

    await knex.raw(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'bookings_booking_request_fk'
            AND conrelid = 'public.bookings'::regclass
        ) THEN
          ALTER TABLE public.bookings
            ADD CONSTRAINT bookings_booking_request_fk
            FOREIGN KEY (booking_request_id)
            REFERENCES public.booking_requests (id)
            ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await knex.raw(`
      CREATE INDEX IF NOT EXISTS bookings_booking_request_id_idx
        ON public.bookings (booking_request_id);
    `);

    // One live slot per booking request.
    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_active_slot_per_request_v1
        ON public.bookings (booking_request_id)
        WHERE booking_request_id IS NOT NULL AND status IN ('hold', 'confirmed');
    `);

    await knex.raw(`
      CREATE TABLE IF NOT EXISTS public.booking_request_events (
        id bigserial PRIMARY KEY,
        booking_request_id integer NOT NULL
          REFERENCES public.booking_requests (id) ON DELETE CASCADE,
        from_status text,
        to_status text NOT NULL,
        actor text NOT NULL CHECK (actor IN ('system', 'client', 'owner', 'admin', 'payment_provider')),
        reason text,
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    await knex.raw(`
      CREATE INDEX IF NOT EXISTS booking_request_events_request_idx
        ON public.booking_request_events (booking_request_id, created_at);
    `);

    // booking_requests datetimes are Strapi "datetime" columns: naive UTC timestamps.
    await knex.raw(`
      CREATE OR REPLACE FUNCTION public.expire_booking_lifecycle()
      RETURNS integer
      LANGUAGE plpgsql
      AS $function$
      DECLARE
        v_now_utc timestamp := (now() AT TIME ZONE 'UTC');
        v_owner integer := 0;
        v_payment integer := 0;
      BEGIN
        IF to_regclass('public.booking_requests') IS NULL
          OR to_regclass('public.bookings') IS NULL
          OR to_regclass('public.booking_request_events') IS NULL
        THEN
          RETURN 0;
        END IF;

        WITH expired AS (
          UPDATE public.booking_requests br
          SET status = 'owner_expired', updated_at = v_now_utc
          WHERE br.status = 'pending_owner'
            AND br.owner_response_due_at IS NOT NULL
            AND br.owner_response_due_at <= v_now_utc
          RETURNING br.id
        )
        INSERT INTO public.booking_request_events (booking_request_id, from_status, to_status, actor, reason)
        SELECT id, 'pending_owner', 'owner_expired', 'system', 'owner_response_deadline' FROM expired;
        GET DIAGNOSTICS v_owner = ROW_COUNT;

        WITH candidates AS (
          SELECT br.id, br.status AS old_status
          FROM public.booking_requests br
          WHERE br.status IN ('awaiting_payment', 'approved_awaiting_payment')
            AND br.payment_due_at IS NOT NULL
            AND br.payment_due_at <= v_now_utc
            AND NOT EXISTS (
              SELECT 1 FROM public.payments p
              WHERE p.booking_request_id = br.id AND p.status = 'succeeded'
            )
          FOR UPDATE OF br
        ),
        expired AS (
          UPDATE public.booking_requests br
          SET status = 'payment_expired', updated_at = v_now_utc
          FROM candidates c
          WHERE br.id = c.id
          RETURNING br.id, c.old_status
        )
        INSERT INTO public.booking_request_events (booking_request_id, from_status, to_status, actor, reason)
        SELECT id, old_status, 'payment_expired', 'system', 'payment_deadline' FROM expired;
        GET DIAGNOSTICS v_payment = ROW_COUNT;

        UPDATE public.bookings b
        SET status = 'expired'
        FROM public.booking_requests br
        WHERE b.booking_request_id = br.id
          AND b.status = 'hold'
          AND br.status IN ('owner_expired', 'payment_expired');

        PERFORM public.expire_holds();

        RETURN v_owner + v_payment;
      END;
      $function$;
    `);

    // Same body as 20260729124500, plus a per-boat-document advisory lock before the overlap check.
    // Without it two concurrent holds on different locale rows of one boat could both pass the check:
    // the EXCLUDE constraint compares boat_id, not the boat document.
    await knex.raw(`
      CREATE OR REPLACE FUNCTION public.hold_booking(
        p_boat_id integer,
        p_slot_start_utc timestamp without time zone,
        p_slot_end_utc timestamp without time zone,
        p_deposit_rate numeric DEFAULT 0.20,
        p_hold_minutes integer DEFAULT 15
      )
      RETURNS TABLE(
        ok boolean,
        code text,
        out_booking_id integer,
        out_public_id uuid,
        out_expires_at timestamp without time zone
      )
      LANGUAGE plpgsql
      AS $function$
      DECLARE
        v_document_id text;
        v_tz text;
        v_local_start timestamp;
        v_local_end timestamp;
        v_weekday integer;
        v_has_custom_rules boolean;
        v_exp timestamp;
        v_id integer;
        v_pub uuid;
        v_start_tz timestamptz := p_slot_start_utc AT TIME ZONE 'UTC';
        v_end_tz timestamptz := p_slot_end_utc AT TIME ZONE 'UTC';
      BEGIN
        IF to_regclass('public.boats') IS NULL
          OR to_regclass('public.bookings') IS NULL
          OR to_regclass('public.boat_availability_rules') IS NULL
          OR to_regclass('public.boat_blackouts') IS NULL
        THEN
          RETURN QUERY SELECT false, 'SCHEMA_NOT_READY', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        IF p_slot_start_utc IS NULL
          OR p_slot_end_utc IS NULL
          OR NOT (p_slot_start_utc < p_slot_end_utc)
        THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        PERFORM public.expire_holds();

        SELECT b.document_id, COALESCE(NULLIF(b.timezone, ''), 'Europe/Podgorica')
        INTO v_document_id, v_tz
        FROM public.boats b
        WHERE b.id = p_boat_id
        LIMIT 1;

        IF v_document_id IS NULL OR v_tz IS NULL THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        PERFORM pg_advisory_xact_lock(hashtextextended('sharmar:boat-slot:' || v_document_id, 0));

        v_local_start := (p_slot_start_utc AT TIME ZONE 'UTC') AT TIME ZONE v_tz;
        v_local_end := (p_slot_end_utc AT TIME ZONE 'UTC') AT TIME ZONE v_tz;

        IF v_local_start::date <> v_local_end::date THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        v_weekday := EXTRACT(ISODOW FROM v_local_start)::int - 1;

        IF EXISTS (
          SELECT 1
          FROM public.boat_blackouts x
          JOIN public.boats b ON b.id = x.boat_id
          WHERE b.document_id = v_document_id
            AND p_slot_start_utc < x.end_utc
            AND p_slot_end_utc > x.start_utc
        ) THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        SELECT EXISTS (
          SELECT 1
          FROM public.boat_availability_rules r
          JOIN public.boats b ON b.id = r.boat_id
          WHERE b.document_id = v_document_id
            AND r.active = true
        ) INTO v_has_custom_rules;

        IF v_has_custom_rules
          AND NOT EXISTS (
            SELECT 1
            FROM public.boat_availability_rules r
            JOIN public.boats b ON b.id = r.boat_id
            WHERE b.document_id = v_document_id
              AND r.active = true
              AND r.weekday = v_weekday
              AND v_local_start::time >= r.start_time_local
              AND v_local_end::time <= r.end_time_local
          )
        THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM public.bookings bk
          JOIN public.boats b ON b.id = bk.boat_id
          WHERE b.document_id = v_document_id
            AND bk.status IN ('hold','deposit_paid','paid_pending_owner','confirmed')
            AND v_start_tz < bk.slot_end_utc
            AND v_end_tz > bk.slot_start_utc
        ) THEN
          RETURN QUERY SELECT false, 'OCCUPIED', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        INSERT INTO public.bookings (
          boat_id, slot_start_utc, slot_end_utc, status,
          deposit_rate, currency, created_at, expires_at
        ) VALUES (
          p_boat_id, v_start_tz, v_end_tz, 'hold',
          p_deposit_rate, 'EUR', now(), now() + make_interval(mins => GREATEST(p_hold_minutes, 1))
        )
        RETURNING bookings.id, bookings.public_id, (bookings.expires_at AT TIME ZONE 'UTC')
        INTO v_id, v_pub, v_exp;

        RETURN QUERY SELECT true, 'CREATED', v_id, v_pub, v_exp;
        RETURN;
      EXCEPTION
        WHEN unique_violation THEN
          RETURN QUERY SELECT false, 'OCCUPIED', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
      END;
      $function$;
    `);
  },

  async down() {
    // Intentionally irreversible: lifecycle tables hold the booking journal.
  },
};
