// Ledgerwise is US-based: times are stored in UTC and shown in New York time with the zone label.

const NEW_YORK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/** "Dec 6, 2026, 9:14 AM EST" */
export function formatNewYork(date: Date): string {
  return NEW_YORK.format(date);
}

const NEW_YORK_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Dec 6, 2026" (for dates where the time of day means nothing, like an article's date) */
export function formatDay(date: Date): string {
  return NEW_YORK_DAY.format(date);
}

const NEW_YORK_CALL = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Tuesday, Dec 8 at 11:00 AM ET": how a call time is written to a prospect (always New York time). */
export function formatCallTime(date: Date): string {
  const parts = Object.fromEntries(NEW_YORK_CALL.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.weekday}, ${parts.month} ${parts.day} at ${parts.hour}:${parts.minute} ${parts.dayPeriod} ET`;
}

const UTC_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/**
 * "Mar 1, 2025" for the date a SOURCE gave (an article's date). UTC on purpose: "2025-03-01" is a
 * calendar date, and showing it in New York time would turn it into "Feb 28". Use formatDay for the
 * moment something happened in our own system.
 */
export function formatSourceDay(date: Date): string {
  return UTC_DAY.format(date);
}
