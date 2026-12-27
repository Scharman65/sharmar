import { isOwnerInternalAuthorized } from "../../../utils/ownerInternalAuth";
import { deliverBookingMessagesNow } from "../../booking-request/services/notify-now";
import {
  RefundBankRejection,
  refundBankKey,
  refundBankSecret,
  submitRefundBank,
  viewRefundBank,
} from "../services/refund-bank";

function internal(ctx: any): boolean {
  if (isOwnerInternalAuthorized(ctx)) return true;
  ctx.status = 401;
  ctx.set("cache-control", "no-store");
  ctx.body = { ok: false, code: "owner_api_token_required" };
  return false;
}

async function answer(ctx: any, work: () => Promise<unknown>, okStatus = 200) {
  ctx.set("cache-control", "no-store");
  try {
    const body = await work();
    ctx.status = okStatus;
    ctx.body = { ok: true, ...(body as object) };
  } catch (err) {
    if (err instanceof RefundBankRejection) {
      ctx.status = err.status;
      ctx.body = { ok: false, code: err.code };
      return;
    }
    throw err;
  }
}

export default {
  // What the guest sees behind the link: the booking number, the fee and whether the form can be used.
  async view(ctx) {
    if (!internal(ctx)) return;
    await answer(ctx, () => viewRefundBank(strapi.db.connection, refundBankSecret(process.env), ctx.params?.token, new Date()));
  },

  // The guest gives the account holder's name and the IBAN. The answer never repeats them.
  async submit(ctx) {
    if (!internal(ctx)) return;
    let bookingRequestId: number | null = null;
    await answer(
      ctx,
      async () => {
        const result = await strapi.db.transaction(({ trx }) =>
          submitRefundBank(trx, refundBankSecret(process.env), ctx.params?.token, ctx.request?.body, {
            now: new Date(),
            key: refundBankKey(process.env),
          })
        );
        bookingRequestId = result.bookingRequestId;
        return { ibanLast4: result.ibanLast4 };
      },
      201
    );
    if (bookingRequestId) await deliverBookingMessagesNow(strapi, bookingRequestId);
  },
};
