import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import { hashOwnerToken } from "../../../utils/internalSecret";
import {
  blackoutReason,
  checkBlackoutRange,
  createOwnerBlackout,
  deleteBlackoutAs,
  listOwnerBlackouts,
  listOwnerGuestSlots,
} from "../services/owner-blackouts";

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function requireOwnerApiToken(ctx: any): boolean {
  if (!isOwnerInternalAuthorized(ctx)) {
    ctx.status = 401;
    ctx.body = {
      ok: false,
      error: "owner_api_token_required",
    };
    return false;
  }

  return true;
}

async function resolveBoatIdByOwnerToken(strapi: any, token: string): Promise<number> {
  const row = await strapi.db.connection.raw(
    `
    select l.boat_id
    from public.booking_requests br
    join public.booking_requests_boat_lnk l
      on l.booking_request_id = br.id
    where br.owner_token_hash = ?
    order by br.id desc
    limit 1
    `,
    [hashOwnerToken(token)]
  );

  const item = row?.rows?.[0] || null;
  return toNumber(item?.boat_id);
}

async function resolveLogicalBoat(strapi: any, boatId: number) {
  const result = await strapi.db.connection.raw(
    `
    select
      requested.id as requested_boat_id,
      requested.document_id,
      array_agg(logical.id order by logical.id)::int[] as boat_ids
    from public.boats requested
    join public.boats logical
      on logical.document_id = requested.document_id
    where requested.id = ?
    group by requested.id, requested.document_id
    limit 1
    `,
    [boatId]
  );

  const row = result?.rows?.[0];
  if (!row?.document_id || !Array.isArray(row.boat_ids)) return null;

  return {
    requestedBoatId: toNumber(row.requested_boat_id),
    documentId: String(row.document_id),
    boatIds: row.boat_ids
      .map((value: unknown) => toNumber(value))
      .filter((value: number) => value > 0),
  };
}

export default {
  async list(ctx) {
    if (!requireOwnerApiToken(ctx)) return;

    const token = cleanString(ctx.query?.token);
    const boatIdFromQuery = toNumber(ctx.query?.boat_id);
    const boatId = boatIdFromQuery || (token ? await resolveBoatIdByOwnerToken(strapi, token) : 0);

    if (!boatId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "boat_id_required" };
      return;
    }

    const logical = await resolveLogicalBoat(strapi, boatId);
    if (!logical) {
      ctx.status = 404;
      ctx.body = { ok: false, error: "boat_not_found" };
      return;
    }

    ctx.body = {
      ok: true,
      boat_id: logical.requestedBoatId,
      boat_document_id: logical.documentId,
      blackouts: await listOwnerBlackouts(strapi.db.connection, logical),
      guest_slots: await listOwnerGuestSlots(strapi.db.connection, logical, cleanString(ctx.query?.lang)),
    };
  },

  // Close time on the owner's boat. The checks and the insert run under the per-boat lock that guest holds
  // use, so a guest cannot take the same time in between (calendar protection, 20.12.2026).
  async create(ctx) {
    if (!requireOwnerApiToken(ctx)) return;

    const body = ctx.request?.body || {};

    const token = cleanString(body.token || ctx.query?.token);
    const boatIdFromBody = toNumber(body.boat_id || ctx.query?.boat_id);
    const boatId = boatIdFromBody || (token ? await resolveBoatIdByOwnerToken(strapi, token) : 0);

    if (!boatId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "boat_id_required" };
      return;
    }

    const logical = await resolveLogicalBoat(strapi, boatId);
    if (!logical) {
      ctx.status = 404;
      ctx.body = { ok: false, error: "boat_not_found" };
      return;
    }

    const range = checkBlackoutRange(body.start_utc, body.end_utc, new Date());
    if ("code" in range) {
      ctx.status = 400;
      ctx.body = { ok: false, error: range.code };
      return;
    }

    const result = await strapi.db.transaction(({ trx }) =>
      createOwnerBlackout(trx, logical, range, blackoutReason(body.reason))
    );

    if ("code" in result) {
      ctx.status = 409;
      ctx.body = { ok: false, error: result.code, conflict_id: result.conflictId, conflict: result.conflict };
      return;
    }

    ctx.status = 201;
    ctx.body = {
      ok: true,
      blackout: result.blackout,
    };
  },

  async remove(ctx) {
    if (!requireOwnerApiToken(ctx)) return;

    const id = toNumber(ctx.params?.id);
    const token = cleanString(ctx.query?.token);
    const boatIdFromQuery = toNumber(ctx.query?.boat_id);
    const boatId = boatIdFromQuery || (token ? await resolveBoatIdByOwnerToken(strapi, token) : 0);

    if (!id) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "valid_id_required" };
      return;
    }

    if (!boatId) {
      ctx.status = 400;
      ctx.body = { ok: false, error: "boat_id_required" };
      return;
    }

    const logical = await resolveLogicalBoat(strapi, boatId);
    if (!logical) {
      ctx.status = 404;
      ctx.body = { ok: false, error: "boat_not_found" };
      return;
    }

    // Time closed by the Sharmar admin stays closed until the admin opens it (24.12.2026).
    const result = await deleteBlackoutAs(strapi.db.connection, logical, id, "owner");
    if ("code" in result) {
      const refused = result.code === "blackout_closed_by_admin" || result.code === "blackout_from_calendar";
      ctx.status = refused ? 403 : 404;
      ctx.body = { ok: false, error: refused ? result.code : "blackout_not_found" };
      return;
    }

    ctx.body = {
      ok: true,
      deleted: result.blackout,
    };
  },
};
