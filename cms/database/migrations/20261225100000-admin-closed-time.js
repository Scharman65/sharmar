'use strict';

/**
 * Closed time set by the admin (24.12.2026): the admin can close a boat for a long period (repair, missing
 * documents, a complaint). boat_blackouts.closed_by says who closed the time; the owner sees an admin
 * closure in his calendar but cannot remove it. Existing rows are the owner's.
 *
 * Additive and safe to run twice.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      ALTER TABLE public.boat_blackouts ADD COLUMN IF NOT EXISTS closed_by text NOT NULL DEFAULT 'owner';
    `);
    await knex.raw(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'boat_blackouts_closed_by_check') THEN
          ALTER TABLE public.boat_blackouts
            ADD CONSTRAINT boat_blackouts_closed_by_check CHECK (closed_by IN ('owner', 'admin'));
        END IF;
      END $$;
    `);
  },

  async down() {
    // Intentionally irreversible.
  },
};
