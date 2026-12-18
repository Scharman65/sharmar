import { factories } from "@strapi/strapi";
import {
  decideBookingMode,
  type BookingMode,
} from "../../booking-request/services/lifecycle";
import {
  loadBoatBookingInfo,
  loadLifecycleSettings,
  ownerHasCompletedRental,
} from "../../booking-request/services/lifecycle-db";
import {
  addDaysIso,
  checkAvailabilityRange,
  loadCalendarWindow,
  minimumLeadHours,
  startsAfterLeadTime,
  todayInTimeZone,
} from "../services/calendar-window";

function clampInt(v: any, min: number, max: number, def: number): number {
  const n = Number.parseInt(String(v ?? ""), 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

export default factories.createCoreController("api::boat.boat", ({ strapi }) => ({
  async get(ctx) {
    const boatId = Number.parseInt(ctx.params.boatId, 10);
    if (!Number.isFinite(boatId) || boatId <= 0) {
      return ctx.badRequest("Invalid boatId");
    }

    const range = checkAvailabilityRange(String(ctx.query.from ?? ""), String(ctx.query.to ?? ""));
    // The CMS tsconfig does not narrow unions on `ok`, so test for the field itself.
    if ("code" in range) {
      ctx.status = 400;
      ctx.body = { ok: false, code: range.code };
      return;
    }

    const stepMinutes = clampInt(ctx.query.step, 30, 240, 60);
    const db = strapi.db.connection;

    const boatRows = await db.raw(
      "SELECT id, timezone, listing_type, published_at FROM boats WHERE id = ? AND published_at IS NOT NULL LIMIT 1",
      [boatId]
    );

    const boat = (boatRows?.rows ?? [])[0];
    if (!boat) {
      return ctx.notFound("Boat not found");
    }
    const timezone = boat.timezone || "Europe/Podgorica";

    let mode: BookingMode;
    let leadHours: number;
    let horizonDays: number;
    let today: string;
    try {
      const [settings, window, info, completed, todayLocal] = await Promise.all([
        loadLifecycleSettings(db),
        loadCalendarWindow(db),
        loadBoatBookingInfo(db, boatId),
        ownerHasCompletedRental(db, boatId),
        todayInTimeZone(db, timezone),
      ]);
      mode = decideBookingMode({
        instantBookingEnabled: Boolean(info?.instantBooking),
        ownerHasCompletedRental: completed,
      });
      leadHours = minimumLeadHours(mode, settings);
      horizonDays = window.horizonDays;
      today = todayLocal;
    } catch (err: any) {
      strapi.log.error(`[availability] booking lifecycle unavailable: ${String(err?.message || err)}`);
      ctx.status = 503;
      ctx.body = { ok: false, code: "booking_lifecycle_unavailable" };
      return;
    }

    // Timestamps leave the database as explicit UTC strings: the driver would otherwise read the
    // naive columns in the Node process time zone.
    const rows = await db.raw(
      `SELECT to_char(slot_start_utc, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS slot_start_utc,
              to_char(slot_end_utc, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS slot_end_utc
       FROM public.get_boat_availability(?, ?::date, ?::date, ?)
       ORDER BY 1`,
      [boatId, range.from, range.to, stepMinutes]
    );

    const slots = ((rows?.rows ?? []) as any[]).map((r) => ({
      slot_start_utc: String(r.slot_start_utc),
      slot_end_utc: String(r.slot_end_utc),
    }));

    ctx.body = {
      ok: true,
      boatId,
      listing_type: boat.listing_type,
      timezone,
      from: range.from,
      to: range.to,
      stepMinutes,
      booking_mode: mode,
      lead_hours: leadHours,
      window: {
        today,
        max_date: addDaysIso(today, horizonDays),
        horizon_days: horizonDays,
      },
      data: startsAfterLeadTime(slots, new Date(), leadHours),
    };
  },
}));
