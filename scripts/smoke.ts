// Opens every page of a running copy of the app (local or live) and checks that it answers 200 and
// shows no error text.
//
//   npm run smoke                                       local production server (http://localhost:3100)
//   npm run smoke -- https://ledgerwise-ai-sdr-gamma.vercel.app
//
// It does not need the login password: it signs the same session cookie the login would, with
// AUTH_SECRET from .env.local. Neither value is ever printed. It only reads pages (GET).
import "./load-env";
import { asc, eq } from "drizzle-orm";
import { signSessionToken, SESSION_COOKIE } from "@/lib/auth/token";
import { getDb } from "@/lib/db";
import { companies, threads, users } from "@/lib/db/schema";

const ERROR_TEXT = ["Application error", "Internal Server Error", "This page couldn’t load", "Unhandled Runtime Error", "digest"];

async function main() {
  const base = (process.argv[2] ?? "http://localhost:3100").replace(/\/$/, "");
  const secret = process.env.AUTH_SECRET;
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  if (!secret || !email) throw new Error("AUTH_SECRET and DEMO_USER_EMAIL must be set in .env.local");

  const db = getDb();
  const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);
  if (!user) throw new Error("The demo user does not exist: run npm run db:seed");
  const cookie = `${SESSION_COOKIE}=${await signSessionToken({ userId: user.id, email: user.email }, secret)}`;

  const leadIds = (await db.select({ id: companies.id }).from(companies).where(eq(companies.researchStatus, "done")).orderBy(asc(companies.id)).limit(3)).map((row) => row.id);
  const threadIds = (await db.select({ id: threads.id }).from(threads).orderBy(asc(threads.id)).limit(3)).map((row) => row.id);
  const paths = [
    "/",
    "/leads",
    "/leads?tab=lower",
    "/leads?tab=review",
    "/leads?tab=not_a_fit",
    "/leads?tab=all",
    ...leadIds.map((id) => `/leads/${id}`),
    "/review",
    "/conversations",
    ...threadIds.map((id) => `/conversations/${id}`),
    "/calls",
    "/settings",
  ];

  console.log(`Checking ${paths.length} pages on ${base}\n`);
  let failures = 0;
  for (const path of paths) {
    const started = Date.now();
    try {
      const response = await fetch(base + path, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
      const html = await response.text();
      const problem =
        response.status !== 200
          ? `HTTP ${response.status}`
          : ERROR_TEXT.find((text) => html.includes(text))
            ? `the page shows error text ("${ERROR_TEXT.find((text) => html.includes(text))}")`
            : null;
      if (problem) failures += 1;
      console.log(`${problem ? "❌" : "✅"} ${path} (${Date.now() - started} ms)${problem ? ` ${problem}` : ""}`);
    } catch (error) {
      failures += 1;
      console.log(`❌ ${path} ${error instanceof Error ? error.message : error}`);
    }
  }

  // A logged-out visitor must be sent to the login page.
  const anonymous = await fetch(`${base}/review`, { redirect: "manual" });
  const redirected = anonymous.status >= 300 && anonymous.status < 400 && (anonymous.headers.get("location") ?? "").includes("/login");
  if (!redirected) failures += 1;
  console.log(`${redirected ? "✅" : "❌"} /review without a login goes to the login page`);

  console.log(`\n${failures === 0 ? "All pages are fine." : `${failures} problem${failures === 1 ? "" : "s"}.`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error("❌ Smoke test failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
