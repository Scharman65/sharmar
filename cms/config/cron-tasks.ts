// Scheduled jobs of the CMS. Each job checks its own switch, so deploying code never starts sending.
import { runExpiryCycle, runTripConfirmationCycle } from "../src/api/booking-request/services/trip-confirmation";
import { notificationDeps } from "../src/api/booking-request/services/notify-now";
import { autoTranslationConfig, runAutoTranslationCycle } from "../src/api/admin-translation/services/auto-translate";
import { calendarSyncEnabled, httpsFetchText, runCalendarSyncCycle } from "../src/api/booking/services/calendar-sync";
import { purgeRefundBankData } from "../src/api/payment/services/refund-bank";

let expiryCycleRunning = false;
let tripCycleRunning = false;
let tripConfigWarned = false;
let translationCycleRunning = false;
let translationConfigWarned = false;
let calendarCycleRunning = false;
const calendarFetchText = httpsFetchText();

export default {
  // Deadlines (24.12.2026): every minute the owner's answer and payment deadlines pass on their own, the
  // time is freed and the guest's e-mail is queued (sent by the trip cycle when e-mail is configured).
  // No switch: this only does what opening a request has always done.
  bookingExpiry: {
    task: async ({ strapi }: { strapi: any }) => {
      if (expiryCycleRunning) return;
      expiryCycleRunning = true;
      try {
        const result = await runExpiryCycle(strapi.db.connection, new Date());
        if (result.expired || result.notices || result.reviewInvites) {
          strapi.log.info(
            `[booking-expiry] expired=${result.expired} guest_notices=${result.notices} review_invites=${result.reviewInvites}`
          );
        }
      } catch (err: any) {
        strapi.log.error(`[booking-expiry] cycle failed: ${err?.message || err}`);
      }
      // Bank accounts given for a fee refund are erased 30 days after the transfer (27.12.2026).
      try {
        const erased = await purgeRefundBankData(strapi.db.connection, new Date());
        if (erased) strapi.log.info(`[refund-bank] erased=${erased}`);
      } catch (err: any) {
        strapi.log.error(`[refund-bank] erase failed: ${err?.message || err}`);
      } finally {
        expiryCycleRunning = false;
      }
    },
    options: { rule: "* * * * *" },
  },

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

  // Automatic translations of boats sent for review (stage A): every 5 minutes.
  autoTranslations: {
    task: async ({ strapi }: { strapi: any }) => {
      const { deps, missing } = autoTranslationConfig(process.env);
      if (!deps) {
        if (!translationConfigWarned && !(missing.length === 1 && missing[0] === "AUTO_TRANSLATION_ENABLED")) {
          strapi.log.warn(`[auto-translation] switched on but not configured; missing: ${missing.join(", ")}`);
          translationConfigWarned = true;
        }
        return;
      }
      if (translationCycleRunning) return;
      translationCycleRunning = true;
      try {
        const result = await runAutoTranslationCycle(strapi, deps);
        if (result.translated || result.failed) {
          strapi.log.info(
            `[auto-translation] translated=${result.translated} needs_review=${result.needsReview} failed=${result.failed} skipped=${result.skipped}`
          );
        }
      } catch (err: any) {
        strapi.log.error(`[auto-translation] cycle failed: ${err?.message || err}`);
      } finally {
        translationCycleRunning = false;
      }
    },
    options: { rule: "*/5 * * * *" },
  },

  // Calendar sync (26.12.2026): iCal links of a boat's other calendars, each read every 15 minutes; their busy
  // time becomes closed time. Off until CALENDAR_SYNC_ENABLED=true.
  calendarSync: {
    task: async ({ strapi }: { strapi: any }) => {
      if (!calendarSyncEnabled(process.env)) return;
      if (calendarCycleRunning) return;
      calendarCycleRunning = true;
      try {
        const result = await runCalendarSyncCycle(strapi.db.connection, { fetchText: calendarFetchText, now: new Date() });
        if (result.synced || result.failed || result.newConflicts.length) {
          strapi.log.info(
            `[calendar-sync] synced=${result.synced} failed=${result.failed} events=${result.events} new_conflicts=${result.newConflicts.length}`
          );
        }
        for (const c of result.newConflicts) {
          strapi.log.warn(`[calendar-sync] outside busy time on booking ${c.bookingId} (feed ${c.feedId}) ${c.start_utc}..${c.end_utc}`);
        }
      } catch (err: any) {
        strapi.log.error(`[calendar-sync] cycle failed: ${err?.message || err}`);
      } finally {
        calendarCycleRunning = false;
      }
    },
    options: { rule: "*/5 * * * *" },
  },
};
