import assert from "node:assert/strict";
import test from "node:test";
import {
  assertResendSent,
  resendProviderErrorCode,
  resendSendSucceeded,
} from "./resendSendResult.ts";

test("accepts a successful Resend result with an email id", () => {
  assert.equal(
    resendSendSucceeded({
      data: { id: "email_123" },
      error: null,
    }),
    true
  );
});

test("rejects a provider error even if an id is present", () => {
  assert.equal(
    resendSendSucceeded({
      data: { id: "email_123" },
      error: { name: "validation_error" },
    }),
    false
  );
});

test("rejects a result without an email id", () => {
  assert.equal(
    resendSendSucceeded({
      data: null,
      error: null,
    }),
    false
  );

  assert.equal(
    resendSendSucceeded({
      data: {},
      error: null,
    }),
    false
  );
});

test("extracts only a sanitized provider error code", () => {
  assert.equal(
    resendProviderErrorCode({
      code: "restricted_api_key",
      message: "Sensitive provider message",
    }),
    "restricted_api_key"
  );

  assert.equal(resendProviderErrorCode(null), "unknown");
});

test("assertResendSent returns the email id on success", () => {
  assert.equal(assertResendSent({ data: { id: "email_123" }, error: null }), "email_123");
});

test("assertResendSent throws on a provider error result", () => {
  assert.throws(
    () => assertResendSent({ data: null, error: { name: "validation_error" } }),
    /^Error: resend_send_failed:validation_error$/
  );
});

test("assertResendSent throws on an empty or malformed result", () => {
  assert.throws(() => assertResendSent(undefined), /resend_send_failed:unknown/);
  assert.throws(() => assertResendSent({ id: "legacy_shape" }), /resend_send_failed:unknown/);
});
