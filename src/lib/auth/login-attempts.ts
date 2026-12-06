import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { events } from "@/lib/db/schema";
import { logEvent } from "@/lib/events";
import { LOGIN_WINDOW_MS } from "./login-limit";

// Failed sign-ins are kept in the audit log (`events`) and not in memory: on Vercel, each request can
// run on a different server, so a counter in memory would reset at random. The log needs no new table.
// Only a keyed hash of the visitor's address is stored (see hashIp), never the address itself.

const ACTION = "login.failed";

/** The times of this visitor's wrong passwords inside the window. */
export async function recentLoginFailures(ipHash: string, now: Date): Promise<Date[]> {
  const rows = await getDb()
    .select({ at: events.createdAt })
    .from(events)
    .where(
      and(
        eq(events.action, ACTION),
        gt(events.createdAt, new Date(now.getTime() - LOGIN_WINDOW_MS)),
        sql`${events.data} ->> 'ipHash' = ${ipHash}`,
      ),
    );
  return rows.map((row) => row.at);
}

export async function recordLoginFailure(ipHash: string): Promise<void> {
  await logEvent({ actor: "system", action: ACTION, reason: "Someone entered a wrong password on the sign-in page.", data: { ipHash } });
}
