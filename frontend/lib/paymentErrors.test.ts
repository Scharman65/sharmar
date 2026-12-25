import assert from "node:assert/strict";
import test from "node:test";
import { paymentErrorText, paymentReturnFromSearch, paymentReturnText, returnStateForStatus } from "./paymentErrors.ts";

test("stage 3 error codes read as plain explanations", () => {
  assert.equal(paymentErrorText("ru", "already_paid").title, "Комиссия уже оплачена");
  assert.equal(paymentErrorText("ru", "payment_window_over").title, "Срок оплаты истёк");
  assert.equal(paymentErrorText("en", "hold_expired").title, "The payment deadline has passed");
  assert.equal(paymentErrorText("me", "dodo_not_configured").title, "Online plaćanje je privremeno nedostupno");
  assert.equal(paymentErrorText("ru", "booking_not_payable", "paid_conflict").title, "Оплата получена, но бронь не подтверждена");
  assert.equal(paymentErrorText("ru", "dodo_checkout_failed").title, "Не удалось открыть оплату");
});

test("return from the Dodo checkout", () => {
  assert.deepEqual(paymentReturnFromSearch("?returned=1&payment_id=pay_1&status=succeeded"), { returned: true, failed: false });
  assert.deepEqual(paymentReturnFromSearch("?returned=1&status=failed"), { returned: true, failed: true });
  assert.deepEqual(paymentReturnFromSearch(""), { returned: false, failed: false });
  assert.deepEqual(paymentReturnFromSearch("status=failed"), { returned: false, failed: false });
  assert.equal(returnStateForStatus("confirmed"), "confirmed");
  assert.equal(returnStateForStatus("paid_conflict"), "conflict");
  assert.equal(returnStateForStatus("approved_awaiting_payment"), null);
  assert.match(paymentReturnText("ru", "waiting").text, /не платите повторно/);
  assert.match(paymentReturnText("en", "slow").text, /Do not pay again/);
});
