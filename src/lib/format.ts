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
