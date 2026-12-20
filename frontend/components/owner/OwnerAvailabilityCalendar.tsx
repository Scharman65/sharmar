"use client";

import { blackoutCoversLocalDay, localDayKey, OWNER_BLACKOUT_TIME_ZONE } from "@/lib/ownerBlackouts";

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

export function OwnerAvailabilityCalendar({ lang, blackouts }: OwnerAvailabilityCalendarProps) {
  const locale = localeForLang(lang);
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

          return (
            <div
              key={key}
              style={{
                minHeight: 86,
                borderRadius: 14,
                border: isToday
                  ? "2px solid #0f172a"
                  : isClosed
                    ? "1px solid rgba(220,38,38,0.35)"
                    : "1px solid rgba(15,23,42,0.10)",

                background: isClosed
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

              <div
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: isClosed ? "#991b1b" : "#166534",
                }}
              >
                {isClosed ? (lang === "ru" ? "Закрыто" : lang === "me" ? "Zatvoreno" : "Closed") : (lang === "ru" ? "Открыто" : lang === "me" ? "Otvoreno" : "Open")}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
