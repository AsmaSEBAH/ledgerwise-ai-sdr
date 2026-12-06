import "server-only";
import { createCalClient, type CalendarClient } from "./cal";
import { eventTypeConfigFromEnv } from "./event-type";

/** The real Cal.com calendar, from the settings in .env.local / Vercel. */
export function liveCalendar(): CalendarClient {
  const config = eventTypeConfigFromEnv();
  if (!config.apiKey) throw new Error("Calendar booking is not set up (CAL_API_KEY is missing).");
  return createCalClient({ ...config, apiKey: config.apiKey });
}

/** The only address Cal.com invites are sent to. Never a real prospect. */
export function demoAttendeeEmail(): string {
  const email = process.env.DEMO_ATTENDEE_EMAIL?.trim();
  if (!email) throw new Error("Calendar booking is not set up (DEMO_ATTENDEE_EMAIL is missing).");
  return email;
}
