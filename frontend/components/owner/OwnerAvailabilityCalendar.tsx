"use client";

import {
  GUEST_SLOT_SHORT,
  blackoutCoversLocalDay,
  guestSlotsOnDay,
  localDayKey,
  slotTimeOnDay,
  OWNER_BLACKOUT_TIME_ZONE,
  type OwnerGuestSlot,
  type OwnerGuestSlotKind,
} from "@/lib/ownerBlackouts";

type OwnerBlackout = {
  id: number;
  boat_id: number;
  start_utc: string;
  end_utc: string;
  reason?: string;
  created_at?: string;
};

type OwnerAvailabilityCalendarProps = {
  lang: string;
  blackouts: OwnerBlackout[];
  // Guest requests and bookings (24.12.2026): before, a day with a guest request read "Open".
  guestSlots?: OwnerGuestSlot[];
};

const SLOT_COLORS: Record<OwnerGuestSlotKind, string> = {
  booked: "#1d4ed8",
  waiting_owner: "#b45309",
  waiting_payment: "#b45309",
  guest_checkout: "#64748b",
};

function localeForLang(lang: string): string {
  if (lang === "ru") return "ru-RU";
  if (lang === "me") return "sr-Latn-ME";
  return "en-US";
}

// The next 30 calendar days in the boat's time zone (Montenegro), each as a YYYY-MM-DD key.
// Noon UTC of each day is used only to print the weekday and day number for that key.
function buildDayKeys(): string[] {
  const today = localDayKey(new Date());
  const base = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: 30 }, (_, index) => new Date(base + index * 86_400_000).toISOString().slice(0, 10));
}

export function OwnerAvailabilityCalendar({ lang, blackouts, guestSlots = [] }: OwnerAvailabilityCalendarProps) {
  const locale = localeForLang(lang);
  const l = lang === "ru" || lang === "me" ? lang : "en";
  const days = buildDayKeys();
  const todayKey = localDayKey(new Date());

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(86px, 1fr))",
          gap: 8,
        }}
      >
        {days.map((key) => {
          const day = new Date(`${key}T12:00:00Z`);
          const isToday = key === todayKey;

          const dayBlackouts = blackouts.filter((blackout) =>
            blackoutCoversLocalDay(blackout.start_utc, blackout.end_utc, key, OWNER_BLACKOUT_TIME_ZONE)
          );
          const isClosed = dayBlackouts.length > 0;
          const daySlots = guestSlotsOnDay(guestSlots, key, OWNER_BLACKOUT_TIME_ZONE);
          const isBooked = daySlots.some((slot) => slot.kind === "booked");
          const isWaiting = !isBooked && daySlots.length > 0;

          return (
            <div
              key={key}
              style={{
                minHeight: 86,
                borderRadius: 14,
                border: isToday
                  ? "2px solid #0f172a"
                  : isBooked
                    ? "1px solid rgba(29,78,216,0.35)"
                    : isWaiting
                      ? "1px solid rgba(180,83,9,0.35)"
                      : isClosed
                        ? "1px solid rgba(220,38,38,0.35)"
                        : "1px solid rgba(15,23,42,0.10)",

                background: isBooked
                  ? "rgba(29,78,216,0.12)"
                  : isWaiting
                    ? "rgba(245,158,11,0.16)"
                    : isClosed
                      ? "rgba(220,38,38,0.12)"
                      : isToday
                        ? "rgba(15,23,42,0.08)"
                        : "rgba(255,255,255,0.68)",
                padding: 10,
                display: "grid",
                alignContent: "space-between",
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  {new Intl.DateTimeFormat(locale, {
                    weekday: "short",
                    timeZone: "UTC",
                  }).format(day)}
                </div>

                <div style={{ marginTop: 2, fontSize: 18, fontWeight: 800 }}>
                  {new Intl.DateTimeFormat(locale, {
                    day: "2-digit",
                    timeZone: "UTC",
                  }).format(day)}
                </div>
              </div>

              <div style={{ display: "grid", gap: 2, fontSize: 11, fontWeight: 800 }}>
                {daySlots.map((slot) => (
                  <div key={slot.id} style={{ color: SLOT_COLORS[slot.kind] }}>
                    {GUEST_SLOT_SHORT[slot.kind][l]} {slotTimeOnDay(slot.start_utc, slot.end_utc, key, lang, OWNER_BLACKOUT_TIME_ZONE)}
                  </div>
                ))}
                {isClosed ? <div style={{ color: "#991b1b" }}>{l === "ru" ? "Закрыто" : l === "me" ? "Zatvoreno" : "Closed"}</div> : null}
                {!isClosed && daySlots.length === 0 ? (
                  <div style={{ color: "#166534" }}>{l === "ru" ? "Свободно" : l === "me" ? "Slobodno" : "Free"}</div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
