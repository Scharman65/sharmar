'use strict';

/**
 * Security audit 23.12.2026: the Public role could call GET /api/upload/files and /api/upload/files/:id,
 * i.e. anyone on the internet could list every uploaded file, owners' passports and ID documents included,
 * with their URLs. The site never uses these endpoints (boat and route photos come with the boat/route API),
 * so the two permissions are removed from the Public role.
 *
 * Only these two actions of the Public role are touched. Safe to run twice; does nothing if the
 * users-permissions tables are missing.
 */
const ACTIONS = ['plugin::upload.content-api.find', 'plugin::upload.content-api.findOne'];

module.exports = {
  async up(knex) {
    const exists = await knex.raw(
      `SELECT to_regclass('public.up_permissions') IS NOT NULL
          AND to_regclass('public.up_permissions_role_lnk') IS NOT NULL
          AND to_regclass('public.up_roles') IS NOT NULL AS ok`
    );
    const row = (exists.rows || exists)[0];
    if (!row || row.ok !== true) return;

    const ids = ((await knex.raw(
      `SELECT DISTINCT p.id
       FROM public.up_permissions p
       JOIN public.up_permissions_role_lnk l ON l.permission_id = p.id
       JOIN public.up_roles r ON r.id = l.role_id
       WHERE r.type = 'public' AND p.action = ANY(?::text[])`,
      [ACTIONS]
    )).rows || []).map((r) => Number(r.id));
    if (!ids.length) return;

    // Unlink from the Public role only, then drop the permission rows no other role still uses.
    await knex.raw(
      `DELETE FROM public.up_permissions_role_lnk
       WHERE permission_id = ANY(?::int[])
         AND role_id IN (SELECT id FROM public.up_roles WHERE type = 'public')`,
      [ids]
    );
    await knex.raw(
      `DELETE FROM public.up_permissions p
       WHERE p.id = ANY(?::int[])
         AND NOT EXISTS (SELECT 1 FROM public.up_permissions_role_lnk l WHERE l.permission_id = p.id)`,
      [ids]
    );
  },

  async down() {
    // Intentionally irreversible: the listing must not come back by accident.
  },
};
