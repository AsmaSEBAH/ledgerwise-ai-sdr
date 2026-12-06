// Chooses the three times to offer a prospect from the calendar's free times. Pure: no network.
//
// Rules (so the offer looks like a person made it, and is never a surprise):
//   - business days only (Monday to Friday, New York time), starting TOMORROW, never today;
//   - between 9:00 AM and 5:00 PM New York time;
//   - at least 12 hours from now;
//   - one time on each of the next three days that have a free time, near 11 AM, 2 PM and 11 AM;
//   - fewer than three such days: add a second time on a day already used, at least 90 minutes apart.
import { CALL_TIME_ZONE } from "./cal";

const ZONE_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: CALL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type NewYorkTime = { day: string; weekday: string; minutes: number };

/** "2026-12-08", "Tue" and minutes since midnight, for this moment in New York. */
export function newYorkTime(date: Date): NewYorkTime {
  const parts = Object.fromEntries(ZONE_PARTS.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const WORKDAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);
const DAY_START = 9 * 60;
const DAY_END = 17 * 60;
const MIN_LEAD_MS = 12 * 60 * 60 * 1000;
const TARGET_MINUTES = [11 * 60, 14 * 60, 11 * 60];
const MIN_GAP_MINUTES = 90;

/** How far ahead to look for free times (in days). The caller asks the calendar for this much. */
export const OFFER_WINDOW_DAYS = 14;

export function pickOfferTimes(freeSlots: string[], now: Date, count = 3): string[] {
  const today = newYorkTime(now).day;
  const usable = freeSlots
    .map((iso) => ({ iso, date: new Date(iso) }))
    .filter(({ date }) => !Number.isNaN(date.getTime()) && date.getTime() - now.getTime() >= MIN_LEAD_MS)
    .map(({ iso, date }) => ({ iso, ...newYorkTime(date) }))
    .filter((slot) => slot.day > today && WORKDAYS.has(slot.weekday) && slot.minutes >= DAY_START && slot.minutes < DAY_END)
    .sort((a, b) => a.iso.localeCompare(b.iso));

  const byDay = new Map<string, typeof usable>();
  for (const slot of usable) byDay.set(slot.day, [...(byDay.get(slot.day) ?? []), slot]);

  const chosen: typeof usable = [];
  [...byDay.values()].slice(0, count).forEach((daySlots, index) => {
    const target = TARGET_MINUTES[index % TARGET_MINUTES.length];
    chosen.push([...daySlots].sort((a, b) => Math.abs(a.minutes - target) - Math.abs(b.minutes - target))[0]);
  });

  // Fewer than `count` days: add other times on the days already used.
  for (const slot of usable) {
    if (chosen.length >= count) break;
    const apart = chosen.every((other) => other.day !== slot.day || Math.abs(other.minutes - slot.minutes) >= MIN_GAP_MINUTES);
    if (!chosen.includes(slot) && apart) chosen.push(slot);
  }
  return chosen.sort((a, b) => a.iso.localeCompare(b.iso)).map((slot) => slot.iso);
}
