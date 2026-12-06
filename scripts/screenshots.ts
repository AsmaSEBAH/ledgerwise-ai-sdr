// Takes a screenshot of every page at desktop and phone width, and checks two things a screenshot
// cannot say in words: does the page scroll sideways, and did the browser log an error.
//
//   npm run screenshots -- http://localhost:3500 <folder for the PNG files>
//
// Like the smoke test it signs the session cookie itself (AUTH_SECRET from .env.local, never printed),
// so it needs no password. It only reads pages, except for the last step, which types wrong passwords
// on the login page from a made-up visitor address to see the rate limit work (`--login-limit`).
// It drives the Chromium that Playwright already installed on this machine (playwright-core downloads nothing).
import "./load-env";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { signSessionToken, SESSION_COOKIE } from "@/lib/auth/token";
import { getDb } from "@/lib/db";
import { companies, threads, users } from "@/lib/db/schema";

const SIZES = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
] as const;

/** The Chromium that `npx playwright install chromium` put on this machine (or BROWSER_PATH). */
function findBrowser(): string {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  const root = path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (existsSync(root)) {
    const folder = readdirSync(root).find((name) => name.startsWith("chromium-"));
    const exe = folder ? path.join(root, folder, "chrome-win64", "chrome.exe") : "";
    if (exe && existsSync(exe)) return exe;
  }
  return chromium.executablePath();
}

type Shot = { name: string; path: string; prepare?: (page: Page) => Promise<void> };

async function takeShots(browser: Browser, base: string, outDir: string, shots: Shot[], cookie: string | null): Promise<number> {
  let problems = 0;
  for (const size of SIZES) {
    const context: BrowserContext = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
    if (cookie) await context.addCookies([{ name: SESSION_COOKIE, value: cookie, url: base }]);
    for (const shot of shots) {
      const page = await context.newPage();
      const logged: string[] = [];
      page.on("console", (message) => message.type() === "error" && logged.push(message.text().slice(0, 160)));
      page.on("pageerror", (error) => logged.push(error.message.slice(0, 160)));
      try {
        await page.goto(base + shot.path, { waitUntil: "networkidle", timeout: 60_000 });
        if (shot.prepare) await shot.prepare(page);
        // A page wider than the window means something sticks out on a phone.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await page.screenshot({ path: path.join(outDir, `${shot.name}-${size.name}.png`), fullPage: true });
        const note = [overflow > 1 ? `scrolls sideways by ${overflow}px` : "", logged.length ? `browser errors: ${logged.join(" | ")}` : ""].filter(Boolean).join("; ");
        if (note) problems += 1;
        console.log(`${note ? "⚠️ " : "✅"} ${shot.name} (${size.name})${note ? ` ${note}` : ""}`);
      } catch (error) {
        problems += 1;
        console.log(`❌ ${shot.name} (${size.name}) ${error instanceof Error ? error.message.split("\n")[0] : error}`);
      }
      await page.close();
    }
    await context.close();
  }
  return problems;
}

/** Six wrong passwords from a made-up address: the limit must show up, and a real visitor must not be touched. */
async function checkLoginLimit(browser: Browser, base: string): Promise<boolean> {
  // 203.0.113.0/24 is reserved for documentation, so this address belongs to nobody. A new one on every run,
  // so the failures of an earlier run (they last 10 minutes) cannot change this run's count.
  const fakeAddress = `203.0.113.${1 + (Date.now() % 250)}`;
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": fakeAddress } });
  const page = await context.newPage();
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase() ?? "";
  const seen: string[] = [];
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', `not-the-password-${attempt}`);
    await page.click('button[type="submit"]');
    // Next also has an invisible element with role="alert" (its page announcer), so name the paragraph.
    const alert = page.locator('p[role="alert"]');
    await alert.waitFor({ timeout: 30_000 });
    // The same alert element is reused: wait until its text changes from the previous try.
    await page.waitForFunction(
      (previous) => (document.querySelector('p[role="alert"]')?.textContent ?? "") !== previous,
      seen[seen.length - 1] ?? "",
      { timeout: 30_000 },
    ).catch(() => undefined);
    seen.push((await alert.first().innerText()).trim());
    console.log(`   try ${attempt}: ${seen[seen.length - 1]}`);
  }
  await context.close();
  const waits = seen.filter((text) => text.includes("Too many wrong passwords"));
  const okay = !seen.slice(0, 4).some((text) => text.includes("Too many")) && waits.length >= 2 && seen[3].includes("1 try left");
  console.log(`${okay ? "✅" : "❌"} login limit: tries 1-4 answered normally, tries 5 and 6 asked the visitor to wait`);
  return okay;
}

/** The right password still signs in (the limit must never lock out the people it is there to protect). */
async function checkRealSignIn(browser: Browser, base: string): Promise<boolean> {
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;
  if (!email || !password) {
    console.log("⚠️  real sign-in not checked: DEMO_USER_EMAIL and DEMO_USER_PASSWORD are not both set");
    return true;
  }
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${1 + ((Date.now() + 111) % 250)}` } });
  const page = await context.newPage();
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  const signedIn = await page.waitForURL(`${base}/`, { timeout: 30_000 }).then(() => true, () => false);
  await context.close();
  console.log(`${signedIn ? "✅" : "❌"} the right password signs in and opens Today`);
  return signedIn;
}

async function main() {
  const args = process.argv.slice(2);
  const withLoginLimit = args.includes("--login-limit");
  const [baseArg, outArg] = args.filter((arg) => !arg.startsWith("--"));
  const base = (baseArg ?? "http://localhost:3500").replace(/\/$/, "");
  if (!outArg) throw new Error("Give the folder for the screenshots as the second argument");
  const outDir = path.resolve(outArg);
  mkdirSync(outDir, { recursive: true });

  const secret = process.env.AUTH_SECRET;
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  if (!secret || !email) throw new Error("AUTH_SECRET and DEMO_USER_EMAIL must be set in .env.local");
  const db = getDb();
  const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);
  if (!user) throw new Error("The demo user does not exist: run npm run db:seed");
  const token = await signSessionToken({ userId: user.id, email: user.email }, secret);

  const [lead] = await db.select({ id: companies.id }).from(companies).where(eq(companies.researchStatus, "done")).orderBy(asc(companies.id)).limit(1);
  const [thread] = await db.select({ id: threads.id }).from(threads).orderBy(asc(threads.id)).limit(1);

  const openScoreGuide = async (page: Page) => {
    await page.getByText("How scores work").first().click();
  };
  const signedIn: Shot[] = [
    { name: "today", path: "/" },
    { name: "leads", path: "/leads" },
    { name: "leads-score-guide", path: "/leads", prepare: openScoreGuide },
    ...(lead ? [{ name: "lead-detail", path: `/leads/${lead.id}` }] : []),
    { name: "review", path: "/review" },
    { name: "conversations", path: "/conversations" },
    { name: "conversations-needs-you", path: "/conversations?status=needs_you" },
    ...(thread ? [{ name: "conversation-detail", path: `/conversations/${thread.id}` }] : []),
    { name: "calls", path: "/calls" },
    { name: "settings", path: "/settings" },
  ];

  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  try {
    console.log(`Screenshots of ${base} → ${outDir}\n`);
    let problems = await takeShots(browser, base, outDir, [{ name: "login", path: "/login" }], null);
    problems += await takeShots(browser, base, outDir, signedIn, token);
    if (withLoginLimit && !(await checkLoginLimit(browser, base))) problems += 1;
    if (withLoginLimit && !(await checkRealSignIn(browser, base))) problems += 1;
    console.log(problems === 0 ? "\nAll pages look fine to the machine. Now look at the pictures." : `\n${problems} thing(s) to look at.`);
    process.exitCode = problems === 0 ? 0 : 1;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
