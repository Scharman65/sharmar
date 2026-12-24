import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";

export default {
  async list(ctx) {
    if (!isOwnerInternalAuthorized(ctx)) {
      ctx.status = 401;
      ctx.set("cache-control", "no-store");
      ctx.body = { ok: false, error: "owner_api_token_required" };
      return;
    }

    try {
      const userIdRaw = String(ctx.query?.user_id || "").trim();
      const userId = Number(userIdRaw);

      if (!Number.isFinite(userId) || userId <= 0) {
        ctx.status = 400;
        ctx.body = {
          ok: false,
          error: "invalid_user_id",
        };
        return;
      }

      const rows = await strapi.db.connection.raw(
        `
        select
          boats.id,
          boats.document_id as "documentId",
          boats.title,
          boats.slug,
          boats.locale,
          boats.description,
          boats.boat_type,
          boats.vessel_type,
          boats.propulsion,
          boats.listing_type,
          boats.capacity,
          boats.length_m,
          boats.year,
          boats.engine_hp,
          boats.currency,
          boats.price_per_hour,
          boats.price_per_day,
          boats.price_per_week,
          boats.deposit,
          boats.sale_price,
          boats.min_rental_hours,
          l.id as home_marina_id,
          l.name as home_marina_name,
          cover.url as cover_url,
          cover.file_id as cover_file_id,
          coalesce(images.file_ids, array[]::integer[]) as image_file_ids,
          boats.timezone,
          true as booking_enabled,
          coalesce(boats.instant_booking, false) as instant_booking,
          boats.verified_listing,
          boats.featured_listing,
          boats.contacts_visible,
          coalesce(boats.moderation_status, 'draft') as moderation_status,
          boats.moderation_comment,
          boats.submitted_for_review_at,
          boats.reviewed_at,
          boats.owner_phone,
          boats.owner_whatsapp,
          boats.owner_viber,
          boats.created_by_id,
          boats.owner_user_id,
          boats.updated_at,
          boats.created_at,
          boats.published_at,
          -- Live in the catalogue: a published row of the same boat exists. The owner edits the draft;
          -- guests keep seeing the published version until the admin publishes the changes (24.12.2026).
          exists (
            select 1 from public.boats live
            where live.document_id = boats.document_id and live.published_at is not null
          ) as is_live
        from (
          select
            b.*,
            -- The owner's own draft: drafts first, the language the owner wrote in (the first draft row;
            -- translations are added later), not whichever row happens to be newest.
            row_number() over (
              partition by coalesce(b.document_id, b.slug, b.id::text)
              order by (b.published_at is null) desc, b.id asc
            ) as rn
          from public.boats b
          where (
            b.owner_user_id = ?
            or b.created_by_id = ?
          )
            and b.archived_at is null
        ) boats
        left join public.boats_home_marina_lnk bhml
          on bhml.boat_id = boats.id
        left join public.locations l
          on l.id = bhml.location_id
        left join lateral (
          select f.id as file_id, f.url
          from public.files_related_mph frm
          join public.files f
            on f.id = frm.file_id
          join public.boats media_boats
            on media_boats.id = frm.related_id
          where frm.related_type = 'api::boat.boat'
            and frm.field = 'cover'
            and coalesce(media_boats.document_id, media_boats.slug, media_boats.id::text) = coalesce(boats.document_id, boats.slug, boats.id::text)
          order by frm."order" asc nulls last, frm.id asc
          limit 1
        ) cover on true
        left join lateral (
          select array_agg(file_id order by first_order asc nulls last, first_relation_id asc) as file_ids
          from (
            select
              frm.file_id,
              min(frm."order") as first_order,
              min(frm.id) as first_relation_id
            from public.files_related_mph frm
            join public.boats media_boats
              on media_boats.id = frm.related_id
            where frm.related_type = 'api::boat.boat'
              and frm.field = 'images'
              and coalesce(media_boats.document_id, media_boats.slug, media_boats.id::text) = coalesce(boats.document_id, boats.slug, boats.id::text)
            group by frm.file_id
          ) image_files
        ) images on true
        -- Every non-archived boat of the owner (audit 23.12.2026): titles with "test"/"draft" (e.g. the
        -- Contest yacht brand) and drafts untouched for 30 days used to vanish, and the owner then got
        -- "no access" to their own boat in the cabinet, the calendar and "submit for review".
        where rn = 1
        order by
          boats.published_at desc nulls last,
          boats.updated_at desc,
          boats.id desc
        `,
        [userId, userId]
      );

      ctx.status = 200;
      ctx.body = {
        ok: true,
        user_id: userId,
        boats: rows?.rows || [],
      };
    } catch (e) {
      strapi.log.error(`OWNER_BOATS_BY_USER_ERROR ${e instanceof Error ? e.message : String(e)}`);

      ctx.status = 500;
      ctx.body = {
        ok: false,
        error: "owner_boats_by_user_failed",
      };
    }
  },
};
