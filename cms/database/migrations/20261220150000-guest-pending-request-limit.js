"use strict";

/**
 * Limit on unpaid requests per guest for the same time (decision of 20.12.2026,
 * openspec/changes/calendar-protection, C2).
 *
 * A request holds the boat's time for up to 48 + 12 hours without any payment. Without a limit one person
 * could block many boats for the same weekend. The limit is data, read by the CMS on every new request:
 * a guest (same email or same phone) may have at most this many live unpaid requests whose time overlaps.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      INSERT INTO public.booking_lifecycle_settings (key, value) VALUES
        ('max_pending_requests_per_guest_same_time', '2'::jsonb)
      ON CONFLICT (key) DO NOTHING;
    `);
  },

  async down() {
    // Intentionally irreversible: the CMS requires this setting.
  },
};
