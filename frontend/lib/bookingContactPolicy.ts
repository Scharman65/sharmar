// ADR-0003 §5.4 (3): guest contact details reach the owner only after the booking fee is paid,
// i.e. when the booking request is confirmed (or later completed).

const OWNER_CONTACT_VISIBLE_STATUSES = new Set(["confirmed", "completed"]);

export function canOwnerSeeGuestContacts(requestStatus: string | null | undefined): boolean {
  return OWNER_CONTACT_VISIBLE_STATUSES.has(String(requestStatus || "").trim().toLowerCase());
}
