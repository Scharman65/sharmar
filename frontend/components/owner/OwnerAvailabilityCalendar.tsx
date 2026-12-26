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
  closed_by?: string;
  created_at?: string;
};

type OwnerAvailabilityCalendarProps = {
  lang: string;
  blackouts: OwnerBlackout[];
  // Guest requests and bookings (24.12.2026): before, a day with a guest request read "Open".
  guestSlots?: OwnerGuestSlot[];
  days?: number;
};

// Dark cells with clear colours (24.12.2026): the light grey cells were hard to read on the dark page.
const TONES = {
  free: { background: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.12)", text: "#86efac" },
  booked: { background: "rgba(59,130,246,0.20)", border: "rgba(96,165,250,0.55)", text: "#bfdbfe" },
  waiting: { background: "rgba(245,158,11,0.18)", border: "rgba(251,191,36,0.55)", text: "#fde68a" },
  closed: { background: "rgba(239,68,68,0.16)", border: "rgba(248,113,113,0.5)", text: "#fecaca" },
} as const;

const SLOT_TEXT: Record<OwnerGuestSlotKind, string> = {
  booked: TONES.booked.text,
  waiting_owner: TONES.waiting.text,
  waiting_payment: TONES.waiting.text,
  guest_checkout: "rgba(255,255,255,0.7)",
};

function localeForLang(lang: string): string {
  if (lang === "ru") return "ru-RU";
  if (lang === "me") return "sr-Latn-ME";
  return "en-GB";
}

// The next calendar days in the boat's time zone (Montenegro), each as a YYYY-MM-DD key.
// Noon UTC of each day is used only to print the weekday and day number for that key.
function buildDayKeys(count: number): string[] {
  const today = localDayKey(new Date());
  const base = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: count }, (_, index) => new Date(base + index * 86_400_000).toISOString().slice(0, 10));
}

export function OwnerAvailabilityCalendar({ lang, blackouts, guestSlots = [], days = 30 }: OwnerAvailabilityCalendarProps) {
  const locale = localeForLang(lang);
  const l = lang === "ru" || lang === "me" ? lang : "en";
  const dayKeys = buildDayKeys(days);
  const todayKey = localDayKey(new Date());
  const word = {
    free: l === "ru" ? "Свободно" : l === "me" ? "Slobodno" : "Free",
    closed: l === "ru" ? "Закрыто" : l === "me" ? "Zatvoreno" : "Closed",
    closedAdmin: l === "ru" ? "Закрыто Sharmar" : l === "me" ? "Zatvorio Sharmar" : "Closed by Sharmar",
    closedCalendar: l === "ru" ? "Занято (календарь)" : l === "me" ? "Zauzeto (kalendar)" : "Busy (calendar)",
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))",
          gap: 8,
        }}
      >
        {dayKeys.map((key) => {
          const day = new Date(`${key}T12:00:00Z`);
          const isToday = key === todayKey;

          const dayBlackouts = blackouts.filter((blackout) =>
            blackoutCoversLocalDay(blackout.start_utc, blackout.end_utc, key, OWNER_BLACKOUT_TIME_ZONE)
          );
          const isClosed = dayBlackouts.length > 0;
          const closedByAdmin = dayBlackouts.some((blackout) => blackout.closed_by === "admin");
          const onlyCalendar = dayBlackouts.length > 0 && dayBlackouts.every((blackout) => blackout.closed_by === "calendar");
          const daySlots = guestSlotsOnDay(guestSlots, key, OWNER_BLACKOUT_TIME_ZONE);
          const isBooked = daySlots.some((slot) => slot.kind === "booked");
          const isWaiting = !isBooked && daySlots.length > 0;
          const tone = isBooked ? TONES.booked : isWaiting ? TONES.waiting : isClosed ? TONES.closed : TONES.free;

          return (
            <div
              key={key}
              style={{
                minHeight: 92,
                borderRadius: 12,
                border: isToday ? "2px solid rgba(255,255,255,0.85)" : `1px solid ${tone.border}`,
                background: tone.background,
                padding: 10,
                display: "grid",
                alignContent: "space-between",
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.62)" }}>
                  {new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(day)}
                  {day.getUTCDate() === 1 || key === dayKeys[0]
                    ? ` · ${new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(day)}`
                    : ""}
                </div>

                <div style={{ marginTop: 2, fontSize: 20, fontWeight: 800, color: "#ffffff" }}>
                  {new Intl.DateTimeFormat(locale, { day: "2-digit", timeZone: "UTC" }).format(day)}
                </div>
              </div>

              <div style={{ display: "grid", gap: 2, fontSize: 12, fontWeight: 800, lineHeight: 1.25 }}>
                {daySlots.map((slot) => (
                  <div key={slot.id} style={{ color: SLOT_TEXT[slot.kind] }}>
                    {GUEST_SLOT_SHORT[slot.kind][l]} {slotTimeOnDay(slot.start_utc, slot.end_utc, key, lang, OWNER_BLACKOUT_TIME_ZONE)}
                  </div>
                ))}
                {isClosed ? <div style={{ color: TONES.closed.text }}>{closedByAdmin ? word.closedAdmin : onlyCalendar ? word.closedCalendar : word.closed}</div> : null}
                {!isClosed && daySlots.length === 0 ? <div style={{ color: TONES.free.text }}>{word.free}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
