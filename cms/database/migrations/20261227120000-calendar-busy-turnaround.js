"use strict";

/**
 * Turnaround around busy time from other calendars (decision of 27.12.2026, calendar-protection).
 *
 * A busy block imported from Google / another marketplace (boat_blackouts.closed_by = 'calendar') is a trip
 * elsewhere, so the boat needs the same turnaround after it and before it as after a Sharmar trip.
 * Before: a guest could start at 14:00 right after an external trip that ended at 14:00.
 * Time closed by the owner or the admin still blocks exactly the closed period.
 *
 * Same bodies as 20261220120000 except the boat_blackouts checks in get_boat_availability() and
 * hold_booking(). No table changes; safe to re-run.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      CREATE OR REPLACE FUNCTION public.get_boat_availability(
        p_boat_id integer,
        p_date_from date,
        p_date_to date,
        p_slot_minutes integer DEFAULT 60
      )
      RETURNS TABLE(
        slot_start_utc timestamp without time zone,
        slot_end_utc timestamp without time zone
      )
      LANGUAGE plpgsql
      STABLE
      -- generate_series row estimates make the planner expect billions of rows, so JIT compiles
      -- the query on every call (~0.7 s) for a result of a few hundred rows.
      SET jit = off
      AS $function$
      BEGIN
      IF to_regclass('public.boats') IS NULL
        OR to_regclass('public.bookings') IS NULL
        OR to_regclass('public.boat_availability_rules') IS NULL
        OR to_regclass('public.boat_blackouts') IS NULL
      THEN
        RETURN;
      END IF;

      RETURN QUERY EXECUTE $sql$
      WITH
      cfg AS (
        SELECT * FROM public.booking_calendar_settings()
      ),
      turnaround AS (
        SELECT make_interval(mins => public.booking_turnaround_minutes()) AS iv
      ),
      params AS (
        SELECT
          $1::integer AS requested_boat_id,
          $2::date AS date_from,
          $3::date AS date_to,
          GREATEST($4::integer, 1) AS slot_minutes,
          (now() AT TIME ZONE 'UTC') AS now_utc
      ),
      requested_boat AS (
        SELECT
          b.id,
          b.document_id,
          COALESCE(NULLIF(b.timezone, ''), 'Europe/Podgorica') AS tz
        FROM public.boats b
        JOIN params p ON p.requested_boat_id = b.id
        LIMIT 1
      ),
      bounds AS (
        SELECT
          GREATEST(p.date_from, (now() AT TIME ZONE rb.tz)::date) AS day_from,
          LEAST(p.date_to, (now() AT TIME ZONE rb.tz)::date + c.horizon_days) AS day_to
        FROM params p
        JOIN requested_boat rb ON true
        JOIN cfg c ON true
      ),
      logical_boats AS (
        SELECT b.id
        FROM public.boats b
        JOIN requested_boat rb ON rb.document_id = b.document_id
      ),
      days AS (
        SELECT d::date AS day_local
        FROM bounds bd
        CROSS JOIN generate_series(bd.day_from, bd.day_to, interval '1 day') AS d
      ),
      custom_rules AS (
        SELECT DISTINCT r.weekday, r.start_time_local, r.end_time_local
        FROM public.boat_availability_rules r
        JOIN logical_boats lb ON lb.id = r.boat_id
        WHERE r.active = true
      ),
      effective_rules AS (
        SELECT weekday, start_time_local, end_time_local
        FROM custom_rules
        UNION ALL
        SELECT weekday, c.day_start_local, c.day_end_local
        FROM generate_series(0, 6) AS weekday
        JOIN cfg c ON true
        WHERE NOT EXISTS (SELECT 1 FROM custom_rules)
      ),
      windows AS (
        SELECT
          ((d.day_local::timestamp + r.start_time_local)
            AT TIME ZONE rb.tz) AT TIME ZONE 'UTC' AS win_start_utc,
          ((d.day_local::timestamp + r.end_time_local)
            AT TIME ZONE rb.tz) AT TIME ZONE 'UTC' AS win_end_utc,
          make_interval(mins => p.slot_minutes) AS slot_iv
        FROM params p
        JOIN requested_boat rb ON true
        JOIN days d ON true
        JOIN effective_rules r
          ON r.weekday = EXTRACT(ISODOW FROM d.day_local)::int - 1
      ),
      slots AS (
        SELECT
          w.win_start_utc + (w.slot_iv * s.n) AS slot_start_utc,
          w.win_start_utc + (w.slot_iv * (s.n + 1)) AS slot_end_utc
        FROM windows w
        JOIN LATERAL (
          SELECT generate_series(
            0,
            GREATEST(
              0,
              FLOOR(
                EXTRACT(epoch FROM (w.win_end_utc - w.win_start_utc))
                / EXTRACT(epoch FROM w.slot_iv)
              )::int - 1
            )
          ) AS n
        ) s ON true
        WHERE w.win_start_utc + w.slot_iv <= w.win_end_utc
      )
      SELECT s.slot_start_utc, s.slot_end_utc
      FROM slots s
      JOIN params p ON true
      WHERE s.slot_start_utc > p.now_utc
      AND NOT EXISTS (
        SELECT 1
        FROM public.bookings b
        JOIN logical_boats lb ON lb.id = b.boat_id
        CROSS JOIN turnaround t
        WHERE b.status IN (
          'hold',
          'deposit_paid',
          'paid_pending_owner',
          'confirmed'
        )
          AND NOT (b.status = 'hold' AND b.expires_at IS NOT NULL AND b.expires_at <= now())
          -- The boat needs the turnaround after every trip: after an existing one before this slot,
          -- and after this slot before an existing one.
          AND (s.slot_start_utc AT TIME ZONE 'UTC') < b.slot_end_utc + t.iv
          AND (s.slot_end_utc AT TIME ZONE 'UTC') + t.iv > b.slot_start_utc
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.boat_blackouts x
        JOIN logical_boats lb ON lb.id = x.boat_id
        CROSS JOIN turnaround t
        -- Busy time from another calendar is a trip elsewhere: it gets the turnaround on both sides.
        -- Time closed by the owner or the admin blocks exactly what was closed.
        WHERE s.slot_start_utc < x.end_utc + CASE WHEN x.closed_by = 'calendar' THEN t.iv ELSE interval '0' END
          AND s.slot_end_utc + CASE WHEN x.closed_by = 'calendar' THEN t.iv ELSE interval '0' END > x.start_utc
      )
      ORDER BY s.slot_start_utc;
      $sql$
      USING p_boat_id, p_date_from, p_date_to, p_slot_minutes;
      END;
      $function$;
    `);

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
        v_horizon integer;
        v_day_start time;
        v_day_end time;
        v_turnaround integer;
        v_turnaround_iv interval;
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

        IF v_start_tz <= now() THEN
          RETURN QUERY SELECT false, 'SLOT_IN_PAST', NULL::int, NULL::uuid, NULL::timestamp;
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

        SELECT c.horizon_days, c.day_start_local, c.day_end_local
        INTO v_horizon, v_day_start, v_day_end
        FROM public.booking_calendar_settings() c;

        v_turnaround := public.booking_turnaround_minutes();
        v_turnaround_iv := make_interval(mins => v_turnaround);

        PERFORM pg_advisory_xact_lock(hashtextextended('sharmar:boat-slot:' || v_document_id, 0));

        v_local_start := (p_slot_start_utc AT TIME ZONE 'UTC') AT TIME ZONE v_tz;
        v_local_end := (p_slot_end_utc AT TIME ZONE 'UTC') AT TIME ZONE v_tz;

        IF v_local_start::date <> v_local_end::date THEN
          RETURN QUERY SELECT false, 'INVALID_SLOT', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        IF v_local_start::date > (now() AT TIME ZONE v_tz)::date + v_horizon THEN
          RETURN QUERY SELECT false, 'OUT_OF_HORIZON', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        v_weekday := EXTRACT(ISODOW FROM v_local_start)::int - 1;

        IF EXISTS (
          SELECT 1
          FROM public.boat_blackouts x
          JOIN public.boats b ON b.id = x.boat_id
          WHERE b.document_id = v_document_id
            -- Busy time from another calendar gets the turnaround on both sides (see get_boat_availability).
            AND p_slot_start_utc < x.end_utc + CASE WHEN x.closed_by = 'calendar' THEN v_turnaround_iv ELSE interval '0' END
            AND p_slot_end_utc + CASE WHEN x.closed_by = 'calendar' THEN v_turnaround_iv ELSE interval '0' END > x.start_utc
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

        IF NOT v_has_custom_rules
          AND (
            v_local_start::time < v_day_start
            OR v_local_end::time > v_day_end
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
            AND v_start_tz < bk.slot_end_utc + v_turnaround_iv
            AND v_end_tz + v_turnaround_iv > bk.slot_start_utc
        ) THEN
          RETURN QUERY SELECT false, 'OCCUPIED', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
        END IF;

        INSERT INTO public.bookings (
          boat_id, slot_start_utc, slot_end_utc, status,
          deposit_rate, currency, created_at, expires_at, turnaround_minutes
        ) VALUES (
          p_boat_id, v_start_tz, v_end_tz, 'hold',
          p_deposit_rate, 'EUR', now(), now() + make_interval(mins => GREATEST(p_hold_minutes, 1)), v_turnaround
        )
        RETURNING bookings.id, bookings.public_id, (bookings.expires_at AT TIME ZONE 'UTC')
        INTO v_id, v_pub, v_exp;

        RETURN QUERY SELECT true, 'CREATED', v_id, v_pub, v_exp;
        RETURN;
      EXCEPTION
        WHEN unique_violation OR exclusion_violation THEN
          RETURN QUERY SELECT false, 'OCCUPIED', NULL::int, NULL::uuid, NULL::timestamp;
          RETURN;
      END;
      $function$;
    `);
  },

  async down() {
    // Intentionally irreversible: 20261220120000 holds the previous bodies.
  },
};
