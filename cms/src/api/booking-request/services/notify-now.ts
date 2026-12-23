// Delivers the queued e-mails / pushes of one booking request right away (best effort). Whatever fails here
// stays in the outbox and the scheduled run (every 10 minutes) retries it.
import { loadTripSettings, deliverPendingMessages, resendSender, tripEmailConfigFromEnv } from "./trip-confirmation";
import { vapidFromEnv, webPushSender } from "./owner-push";

export function notificationDeps(env: NodeJS.ProcessEnv) {
  const { config, missing } = tripEmailConfigFromEnv(env);
  if (!config) return { deps: null, missing };
  const vapid = vapidFromEnv(env);
  return {
    deps: {
      send: resendSender(config.apiKey, config.from),
      siteUrl: config.siteUrl,
      adminEmail: config.adminEmail,
      secret: config.secret,
      push: vapid ? webPushSender(vapid) : undefined,
    },
    missing,
  };
}

export async function deliverBookingMessagesNow(strapi: any, bookingRequestId: number): Promise<void> {
  const { deps } = notificationDeps(process.env);
  if (!deps) return;
  const knex = strapi.db.connection;
  try {
    await deliverPendingMessages(knex, {
      ...deps,
      now: new Date(),
      settings: await loadTripSettings(knex),
      onlyBookingRequestId: bookingRequestId,
    });
  } catch (err: any) {
    strapi.log.error(`[notifications] immediate delivery failed: ${err?.message || err}`);
  }
}
