// Scheduled jobs of the CMS. Each job checks its own switch, so deploying code never starts sending.
import { runTripConfirmationCycle } from "../src/api/booking-request/services/trip-confirmation";
import { notificationDeps } from "../src/api/booking-request/services/notify-now";

let tripCycleRunning = false;
let tripConfigWarned = false;

export default {
  // Pre-trip confirmation (D6): every 10 minutes.
  tripConfirmations: {
    task: async ({ strapi }: { strapi: any }) => {
      const { deps, missing } = notificationDeps(process.env);
      if (!deps) {
        if (!tripConfigWarned && !(missing.length === 1 && missing[0] === "TRIP_CONFIRMATION_ENABLED")) {
          strapi.log.warn(`[trip-confirmation] switched on but not configured; missing: ${missing.join(", ")}`);
          tripConfigWarned = true;
        }
        return;
      }
      if (tripCycleRunning) return;
      tripCycleRunning = true;
      try {
        const result = await runTripConfirmationCycle(strapi.db.connection, { ...deps, now: new Date() });
        const d = result.delivered;
        if (result.created || result.silenceAlerts || result.notOpenedAlerts || Object.values(d).some((n) => n > 0)) {
          strapi.log.info(
            `[trip-confirmation] new=${result.created} silence_alerts=${result.silenceAlerts} not_opened_alerts=${result.notOpenedAlerts} sent=${d.sent} retry=${d.retry} failed=${d.failed} no_address=${d.no_address} skipped=${d.skipped}`
          );
        }
      } catch (err: any) {
        strapi.log.error(`[trip-confirmation] cycle failed: ${err?.message || err}`);
      } finally {
        tripCycleRunning = false;
      }
    },
    options: { rule: "*/10 * * * *" },
  },
};
