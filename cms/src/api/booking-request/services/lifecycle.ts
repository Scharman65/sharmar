// ADR-0003 booking lifecycle: pure decision logic (no database access).

export type BookingMode = "instant" | "request";

export const REQUEST_STATUS = {
  awaitingPayment: "awaiting_payment",
  pendingOwner: "pending_owner",
  approvedAwaitingPayment: "approved_awaiting_payment",
  confirmed: "confirmed",
  completed: "completed",
  declined: "declined",
  ownerExpired: "owner_expired",
  paymentExpired: "payment_expired",
  paidConflict: "paid_conflict",
  cancelled: "cancelled",
} as const;

export type RequestStatus = (typeof REQUEST_STATUS)[keyof typeof REQUEST_STATUS];

// Statuses from which the booking fee may be paid (ADR-0003 §7.1).
export const PAYABLE_STATUSES: ReadonlySet<string> = new Set([
  REQUEST_STATUS.awaitingPayment,
  REQUEST_STATUS.approvedAwaitingPayment,
]);

export type TimingRule = {
  minHours: number;
  maxHours: number | null;
  ownerResponseHours: number | null;
  paymentWindowHours: number | null;
};

export type LifecycleSettings = {
  instantHoldMinutes: number;
  checkoutHoldMinutes: number;
  paymentCutoffHoursBeforeStart: number;
  requestModeMinHoursBeforeStart: number;
  cancellationPolicyVersion: string;
};

// How the same guest is recognised across requests (ADR-0003 calendar protection, C2): the e-mail without
// case or spaces, and the phone as digits only. Mail sub-addresses (name+tag@) are kept: they are different
// mailboxes for the guest, and stripping them would merge unrelated test and family addresses.
export type GuestKeys = { email: string | null; phone: string | null };

export function guestIdentityKeys(input: { email?: unknown; phone?: unknown }): GuestKeys {
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const phone = typeof input.phone === "string" ? input.phone.replace(/[^0-9]/g, "") : "";
  return {
    email: /^[^@\s]+@[^@\s]+$/.test(email) ? email : null,
    phone: phone.length >= 6 ? phone : null,
  };
}

const HOUR_MS = 3_600_000;

export function hoursBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / HOUR_MS;
}

export function findTimingRule(rules: readonly TimingRule[], hoursToStart: number): TimingRule | null {
  if (!Number.isFinite(hoursToStart) || hoursToStart < 0) return null;
  for (const rule of rules) {
    if (hoursToStart >= rule.minHours && (rule.maxHours === null || hoursToStart < rule.maxHours)) {
      return rule;
    }
  }
  return null;
}

// ADR-0003 §4.1: instant booking only when the boat allows it AND its owner has completed a rental.
export function decideBookingMode(input: {
  instantBookingEnabled: boolean;
  ownerHasCompletedRental: boolean;
}): BookingMode {
  return input.instantBookingEnabled && input.ownerHasCompletedRental ? "instant" : "request";
}

function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

export type NewRequestPlan =
  | {
      ok: true;
      mode: BookingMode;
      status: RequestStatus;
      ownerResponseDueAt: Date | null;
      paymentDueAt: Date | null;
      holdExpiresAt: Date;
    }
  | { ok: false; code: "too_close_to_start" | "request_mode_unavailable" | "hold_expired" };

export function planNewRequest(input: {
  mode: BookingMode;
  now: Date;
  start: Date;
  holdExpiresAt: Date;
  rules: readonly TimingRule[];
  settings: LifecycleSettings;
}): NewRequestPlan {
  const { mode, now, start, holdExpiresAt, rules, settings } = input;
  if (holdExpiresAt.getTime() <= now.getTime()) return { ok: false, code: "hold_expired" };

  const hoursToStart = hoursBetween(now, start);
  const paymentCutoff = new Date(start.getTime() - settings.paymentCutoffHoursBeforeStart * HOUR_MS);
  if (paymentCutoff.getTime() <= now.getTime()) return { ok: false, code: "too_close_to_start" };

  if (mode === "instant") {
    const paymentDueAt = minDate(holdExpiresAt, paymentCutoff);
    return {
      ok: true,
      mode,
      status: REQUEST_STATUS.awaitingPayment,
      ownerResponseDueAt: null,
      paymentDueAt,
      holdExpiresAt: paymentDueAt,
    };
  }

  if (hoursToStart < settings.requestModeMinHoursBeforeStart) {
    return { ok: false, code: "request_mode_unavailable" };
  }
  const rule = findTimingRule(rules, hoursToStart);
  if (!rule || rule.ownerResponseHours === null) return { ok: false, code: "request_mode_unavailable" };

  // The owner must answer early enough for the guest to still pay before the payment cutoff.
  const ownerResponseDueAt = minDate(new Date(now.getTime() + rule.ownerResponseHours * HOUR_MS), paymentCutoff);
  return {
    ok: true,
    mode,
    status: REQUEST_STATUS.pendingOwner,
    ownerResponseDueAt,
    paymentDueAt: null,
    holdExpiresAt: ownerResponseDueAt,
  };
}

export type ApprovalPlan =
  | { ok: true; paymentDueAt: Date }
  | { ok: false; code: "owner_response_expired" | "too_close_to_start" | "not_pending_owner" };

// ADR-0003 §4.2 / §6: owner approval opens a payment window, never past the payment cutoff.
export function planOwnerApproval(input: {
  status: string;
  now: Date;
  start: Date;
  ownerResponseDueAt: Date | null;
  rules: readonly TimingRule[];
  settings: LifecycleSettings;
}): ApprovalPlan {
  const { status, now, start, ownerResponseDueAt, rules, settings } = input;
  if (status !== REQUEST_STATUS.pendingOwner) return { ok: false, code: "not_pending_owner" };
  if (ownerResponseDueAt && ownerResponseDueAt.getTime() <= now.getTime()) {
    return { ok: false, code: "owner_response_expired" };
  }
  const paymentCutoff = new Date(start.getTime() - settings.paymentCutoffHoursBeforeStart * HOUR_MS);
  const rule = findTimingRule(rules, hoursBetween(now, start));
  const windowHours = rule?.paymentWindowHours ?? null;
  if (windowHours === null) return { ok: false, code: "too_close_to_start" };
  const paymentDueAt = minDate(new Date(now.getTime() + windowHours * HOUR_MS), paymentCutoff);
  if (paymentDueAt.getTime() <= now.getTime()) return { ok: false, code: "too_close_to_start" };
  return { ok: true, paymentDueAt };
}
