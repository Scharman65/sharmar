// One short, human-readable number for a booking request, shown everywhere a guest, an owner or
// support refers to the request (emails, owner page, payment page, thanks page).
// It is derived from the public token, so it needs no storage; it is for reading aloud and searching,
// never for access (links keep using the full tokens).
export function bookingReference(publicToken: string | null | undefined): string {
  const hex = String(publicToken ?? "")
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 8)
    .toUpperCase();
  return hex.length === 8 ? `SH-${hex}` : "";
}

// Boat titles come from owners and sometimes end with punctuation ("Beneteau oceanis 46.");
// sentences that add their own full stop must not print it twice.
export function displayBoatTitle(title: string | null | undefined): string {
  return String(title ?? "")
    .trim()
    .replace(/[\s.。]+$/u, "")
    .trim();
}
