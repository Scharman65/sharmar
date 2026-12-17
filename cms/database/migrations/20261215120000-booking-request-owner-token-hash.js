"use strict";

/**
 * Separate secret token for boat owners (confirm / decline links).
 * Only the sha256 hash is stored. Additive and idempotent.
 */
module.exports = {
  async up(knex) {
    await knex.raw(`
      alter table public.booking_requests
        add column if not exists owner_token_hash varchar(255);
    `);

    await knex.raw(`
      create unique index if not exists booking_requests_owner_token_hash_uidx
        on public.booking_requests (owner_token_hash)
        where owner_token_hash is not null;
    `);
  },
};
