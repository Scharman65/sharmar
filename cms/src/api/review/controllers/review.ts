import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import {
  ReviewRejection,
  boatReviews,
  ownerReply,
  ownerReviews,
  reviewSecret,
  submitReview,
  viewInvite,
} from "../services/reviews";

const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function langOf(raw: unknown): string {
  return raw === "ru" || raw === "me" ? String(raw) : "en";
}

async function answer(ctx: any, work: () => Promise<unknown>, okStatus = 200) {
  ctx.set("cache-control", "no-store");
  try {
    const body = await work();
    ctx.status = okStatus;
    ctx.body = { ok: true, ...(body as object) };
  } catch (err) {
    if (err instanceof ReviewRejection) {
      ctx.status = err.status;
      ctx.body = { ok: false, code: err.code };
      return;
    }
    throw err;
  }
}

function internal(ctx: any): boolean {
  if (isOwnerInternalAuthorized(ctx)) return true;
  ctx.status = 401;
  ctx.set("cache-control", "no-store");
  ctx.body = { ok: false, code: "owner_api_token_required" };
  return false;
}

function ownerUserId(ctx: any): number | null {
  if (!internal(ctx)) return null;
  const id = Number(ctx.query?.user_id ?? ctx.request?.body?.user_id);
  if (!Number.isInteger(id) || id <= 0) {
    ctx.status = 400;
    ctx.body = { ok: false, code: "invalid_user_id" };
    return null;
  }
  return id;
}

export default {
  // The guest opens the link from the e-mail: boat, trip dates and whether a review can be written.
  // The guest's link is opened and submitted through the site's server, never straight from the browser.
  async invite(ctx) {
    if (!internal(ctx)) return;
    await answer(ctx, () => viewInvite(strapi.db.connection, reviewSecret(process.env), ctx.params?.token, langOf(ctx.query?.lang)));
  },

  async submit(ctx) {
    if (!internal(ctx)) return;
    const body = ctx.request?.body || {};
    await answer(
      ctx,
      async () => ({ review: await submitReview(strapi.db.connection, reviewSecret(process.env), ctx.params?.token, body) }),
      201
    );
  },

  // Public: visible reviews of a boat, its average and count.
  async boat(ctx) {
    const documentId = String(ctx.params?.documentId || "");
    if (!DOCUMENT_ID.test(documentId)) {
      ctx.status = 400;
      ctx.body = { ok: false, code: "invalid_document_id" };
      return;
    }
    await answer(ctx, () => boatReviews(strapi.db.connection, documentId));
  },

  async ownerList(ctx) {
    const userId = ownerUserId(ctx);
    if (!userId) return;
    await answer(ctx, async () => ({ reviews: await ownerReviews(strapi.db.connection, userId) }));
  },

  async ownerReply(ctx) {
    const userId = ownerUserId(ctx);
    if (!userId) return;
    await answer(ctx, async () => ({
      review: await ownerReply(strapi.db.connection, { userId, reviewId: Number(ctx.params?.id), text: ctx.request?.body?.text }),
    }));
  },
};
