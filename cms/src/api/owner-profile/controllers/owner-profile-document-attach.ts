import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import { privatizeOwnerDocuments, uploadsDirOf } from "../services/private-documents";

const DOCUMENT_FIELD_BY_TYPE = {
  passport: "passport_document",
  identity: "identity_document",
  license: "license_document",
};

const OWNER_PROFILE_RELATED_TYPE = "api::owner-profile.owner-profile";

function getPositiveInteger(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function getDocumentField(value) {
  if (typeof value !== "string") return null;
  const key = value.trim();
  return DOCUMENT_FIELD_BY_TYPE[key] || null;
}

export default {
  async attach(ctx) {
    try {
      if (!isOwnerInternalAuthorized(ctx)) {
        ctx.status = 401;
        ctx.body = { ok: false, error: "unauthorized" };
        return;
      }

      const body = ctx.request?.body || {};
      const userId = getPositiveInteger(body.user_id);
      const fileId = getPositiveInteger(body.file_id);
      const documentType = typeof body.document_type === "string" ? body.document_type.trim() : "";
      const documentField = getDocumentField(documentType);

      if (!userId || !fileId || !documentField) {
        ctx.status = 400;
        ctx.body = { ok: false, error: "invalid_request" };
        return;
      }

      const knex = strapi.db.connection;

      const ownerProfile = await knex("owner_profiles as op")
        .select("op.id")
        .join("owner_profiles_user_lnk as upl", "upl.owner_profile_id", "op.id")
        .where("upl.user_id", userId)
        .orderBy("op.id", "desc")
        .first();

      if (!ownerProfile?.id) {
        ctx.status = 404;
        ctx.body = { ok: false, error: "owner_profile_not_found" };
        return;
      }

      const file = await knex("files")
        .select("id", "url", "name", "mime", "size")
        .where({ id: fileId })
        .first();

      if (!file?.id) {
        ctx.status = 404;
        ctx.body = { ok: false, error: "file_not_found" };
        return;
      }

      const ownershipTableExists =
        await knex.raw(
          "select to_regclass(" +
          "'public.owner_media_files'" +
          ") as table_name"
        );

      if (
        !ownershipTableExists?.rows?.[0]
          ?.table_name
      ) {
        ctx.status = 403;
        ctx.body = {
          ok: false,
          error: "document_not_owned_by_owner",
        };
        return;
      }

      const ownedMedia =
        await knex("owner_media_files")
          .select("file_id")
          .where({
            user_id: userId,
            file_id: fileId,
          })
          .first();

      if (!ownedMedia?.file_id) {
        ctx.status = 403;
        ctx.body = {
          ok: false,
          error: "document_not_owned_by_owner",
        };
        return;
      }

      const previousLinks = await knex("files_related_mph")
        .select("file_id")
        .where({
          related_id: ownerProfile.id,
          related_type: OWNER_PROFILE_RELATED_TYPE,
          field: documentField,
        });

      await knex.transaction(async (trx) => {
        await trx("files_related_mph")
          .where({
            related_id: ownerProfile.id,
            related_type: OWNER_PROFILE_RELATED_TYPE,
            field: documentField,
          })
          .delete();

        await trx("files_related_mph").insert({
          file_id: fileId,
          related_id: ownerProfile.id,
          related_type: OWNER_PROFILE_RELATED_TYPE,
          field: documentField,
          order: 1,
        });

        // A document moves the owner forward only from the early steps. An approved, rejected, blocked
        // or under-review owner keeps their status (audit 23.12.2026: a blocked owner could unblock
        // themselves by uploading any file, and an approved owner lost approval by updating a passport).
        await trx("owner_profiles")
          .where({ id: ownerProfile.id })
          .update({
            verification_status: trx.raw(
              "case when coalesce(verification_status, 'new') in ('new', 'email_verified', 'whatsapp_verified', 'documents_uploaded') then 'documents_uploaded' else verification_status end"
            ),
            documents_uploaded_at: trx.raw("coalesce(documents_uploaded_at, now())"),
            updated_at: trx.fn.now(),
          });
      });

      // The document leaves the public uploads folder right away (see services/private-documents.ts).
      const privatized = await privatizeOwnerDocuments(knex, uploadsDirOf(strapi), { fileIds: [fileId] });
      if (privatized.problems.length) {
        strapi.log.warn(`[owner-documents] file ${fileId}: ${privatized.problems.join("; ")}`);
      }

      // A replaced document that nothing else uses is deleted, so old passports do not pile up.
      for (const link of previousLinks) {
        const oldId = Number(link.file_id);
        if (!Number.isInteger(oldId) || oldId === fileId) continue;
        const usage = await knex("files_related_mph").count({ n: "*" }).where({ file_id: oldId }).first();
        if (Number(usage?.n ?? 1) > 0) continue;
        const oldFile = await strapi.db.query("plugin::upload.file").findOne({ where: { id: oldId } });
        if (oldFile) await strapi.plugin("upload").service("upload").remove(oldFile);
      }

      const stored = await knex("files").select("url").where({ id: fileId }).first();

      ctx.status = 200;
      ctx.body = {
        ok: true,
        owner_profile_id: ownerProfile.id,
        document_type: documentType,
        document_field: documentField,
        file: {
          id: file.id,
          url: stored?.url ?? null,
          name: file.name,
          mime: file.mime,
          size: file.size,
        },
        verification_status:
          (await knex("owner_profiles").where({ id: ownerProfile.id }).first("verification_status"))?.verification_status ??
          "documents_uploaded",
      };
    } catch (e) {
      strapi.log.error(`OWNER_PROFILE_DOCUMENT_ATTACH_ERROR ${e instanceof Error ? e.message : String(e)}`);

      ctx.status = 500;
      ctx.body = {
        ok: false,
        error: "owner_profile_document_attach_failed",
      };
    }
  },
};
