# Decisions log

Every important decision, the options we rejected, and every mistake the AI (or we) made and how we caught it. This file feeds HOW_I_WORKED.md.

## Before coding: planning with Claude (Sun 6 Dec 2026, 01:45–02:45, Africa/Algiers)

- **Deadline.** The case document gives 72 hours from access (Thu 3 Dec, 16:09), so the deadline is Sun 6 Dec, 16:09. We first assumed 4 days; the plan was compressed to about 14 hours.
- **D1. Thin end-to-end first.** Phases: foundation → research/qualify → write/review → reply/book → evaluation → polish. Risky integrations (deploy, external APIs, booking) come early.
- **D2. One TypeScript app** (Next.js + Tailwind + shadcn/ui + Drizzle) on Vercel. Rejected: a separate Python backend (two deploys, more to explain in 14 hours).
- **D3. "The LLM proposes, code decides."** Every Ledgerwise rule is enforced in code. Rejected: rules written only in prompts.
- **D4. Evidence model.** Each company fact = fact + exact quote + URL; the quote is verified against the fetched page text.
- **D5. Score computed by code** from LLM judgments per criterion. Rejected: the LLM outputs the score directly (harder to explain, less stable).
- **D6. No real emails.** A sandbox sender, plus a reply simulator that uses the same inbound function as a real email. Reason: the companies are real but Ledgerwise is fictional, so real cold emails would be spam.
- **D7. LLMs:** Mistral free tier (main) and Gemini Flash free tier (backup), through the Vercel AI SDK. Rejected: Gemini as main (free quotas were cut and are no longer published), Groq as main (about 8,000 tokens/minute on the free plan), Cerebras (open free tier ended in July 2026).
- **D8. Research:** Tavily search + extract (1,000 free credits/month). Alternatives: Exa, Firecrawl.
- **D9. Booking:** Cal.com API v2 connected to Google Calendar. Rejected: Google Calendar API directly (OAuth apps in "testing" mode get refresh tokens that expire after 7 days, so booking would break during the review).
- **D10. Database:** Neon Postgres (AWS us-east-2). Rejected: Supabase (free projects pause after 7 days of low activity; the app must stay online for 2 weeks).
- **D11. Login:** one shared team login, bcrypt + signed httpOnly cookie. Alternative: Auth.js.
- **D12. After "stop / unsubscribe / not interested":** no reply at all; the suppression list is checked before every send.
- **D13. Loom video of 5 minutes or less** (the Loom free plan stops recording at 5 minutes).
- **D14. Hosting:** Vercel Hobby. Rejected: Render free plan (servers sleep, so the first visit is slow).
- **D15. Claude Code model:** `opusplan` (Opus plans, Sonnet writes the code) to make the Pro plan last; switch to `opus` for hard bugs.
- **D16. Secrets** live only in `.env.local`. Claude Code is denied read access to it (`.claude/settings.json`). `npm run check:keys` prints OK/FAIL only.
- **D17. One database** for local and live (simple; the live demo shows what we research locally).
- **D18. No extra MCP servers or plugins at the start.** Claude Code's built-in web fetch is enough to read docs. Playwright MCP is an option for the polish phase.

## Mistakes and how we caught them

- **Phase 1 · wrong Cal.com API version.** The AI assumed the event-types endpoint used an older `cal-api-version` value. The current API reference requires `2026-06-12`. **Caught by:** reading the docs before writing `check:keys`. This matters because a wrong value silently falls back to an older version of the endpoint instead of failing.
- **Phase 1 · toast vs sonner backwards.** The AI assumed shadcn had deprecated `toast` in favour of `sonner`. It's the reverse: the sonner docs page now redirects to a new Toast component. **Caught by:** the docs check during planning. `shadcn add sonner` still works for the Radix style, so we kept sonner as requested.
- **Phase 1 · flaky test.** The "damaged signature" test changed the *last* character of the JWT signature. The last base64url character partly holds padding bits that decoders ignore. So in about 1 run out of 16 the signature bytes did not change and the token still verified. **Caught by:** the suite failed once (20/21) and then passed on a rerun. A small experiment confirmed it: changing only the padding bits leaves a token valid. **Fix:** the test changes the *first* character. 25 runs out of 25 passed afterwards.
- **Phase 1 · schema push never settled.** The first schema push wrote the array default as `sql'{}'::integer[]`. drizzle-kit reads that default back differently, so every push re-applied it. **Caught by:** running `db:push` a second time, which should have changed nothing. **Fix:** Drizzle's own `.default([])`. Two pushes in a row now report "No changes detected".

## Phase log

(Claude Code appends an entry at the end of each phase.)

### Phase 1: Foundation (Sun 6 Dec 2026, 03:25–04:30, Africa/Algiers)

**Built:**
- A Next.js 16.5 app (App Router, TypeScript strict, Tailwind 4, shadcn/ui).
- The Drizzle schema for all 13 tables, pushed to Neon, and an idempotent seed.
- Login with a signed cookie, and route protection.
- The app shell with 6 pages and their empty states.
- `/api/health`, `npm run check:keys`, and 21 unit tests.

Before writing code, we checked the docs of the versions npm actually installs: the docs bundled with Next.js in `node_modules/next/dist/docs`, plus the shadcn, Drizzle, Cal.com, Gemini, Mistral and Tavily references.

- **P1.1 Cache Components off.** create-next-app 16.4+ turns it on by default. With it on, any page that reads the login cookie or the database must sit inside `<Suspense>`, or the build fails. Every page here is private and per-request, so caching gains nothing. The classic model is simpler to explain: a page that reads cookies renders on every request.
  - Rejected: keeping it on. It means more concepts, and more risk with a deadline.
  - Revisit if Next.js 17 makes it mandatory.
- **P1.2 Two layers of route protection,** as the Next.js 16 auth guide recommends:
  - `src/proxy.ts` (the new name for middleware) checks the signed cookie on every request and never touches the database.
  - `requireSession()` checks again next to the data. Today that is the layout; from phase 2 it is every data function and server action.
  - Public paths: `/login`, `/api/health` and static files. A logged-out API call gets 401 JSON instead of a redirect.
- **P1.3 Session = HS256 JWT (jose) in a cookie:** httpOnly, SameSite=Lax, 7 days, Secure in production. The payload `{userId, email}` is checked with Zod after the signature check.
  - Rejected: a sessions table (D11: stateless is enough for one shared login).
  - Trade-off: logout deletes the cookie, but a copied token stays valid until it expires. Rotating `AUTH_SECRET` logs everyone out.
- **P1.4 Passwords:** bcryptjs (pure JavaScript, so nothing to compile on Windows or Vercel), cost 12. Unknown emails are still compared against a dummy hash, so response time does not reveal which emails exist.
- **P1.5 Schema conventions:**
  - Integer identity IDs: an LLM cites "12" more reliably than a UUID.
  - `timestamptz` for all times.
  - Statuses are text columns with a TypeScript list of allowed values, not Postgres enums, so adding a status is a code change rather than a migration.
  - `emails` holds every outbound email, from draft to sent (first emails and replies). `messages` holds what was actually exchanged, in both directions.
  - Drizzle `relations()` are deferred: they are TypeScript only and need no migration.
- **P1.6 Lazy database client** (`getDb()`), so `next build` never connects. Proved by building with `DATABASE_URL=not-a-database`.
- **P1.7 Env loading:** scripts and drizzle-kit load `.env.local` with Node's built-in `process.loadEnvFile` (`scripts/load-env.ts`). Variables already set in the shell win. Rejected: dotenv (an extra dependency for something Node already does).
- **P1.8 shadcn:** Radix with the Vega preset (Lucide icons, Inter). shadcn 4.x now defaults to Base UI; we pinned Radix because it is the most widely documented. The deep-green accent is set by hand in `globals.css`. shadcn now installs `cn` (published by shadcn) in place of clsx + tailwind-merge.
- **P1.9 Scaffold details:**
  - We scaffolded into `_scaffold/ledgerwise-ai-sdr`, because create-next-app uses the folder name as the npm package name, and those cannot start with `_`.
  - We kept the generated `AGENTS.md`. It points coding agents to the docs bundled with the installed Next.js, and `next dev` keeps it up to date.
  - We removed the sample page and images, and replaced the favicon with a green "L" icon.
- **P1.10 Tests:** Vitest 5 with its config in `vitest.config.mts` (with `.ts`, Vite warned about ESM syntax), node environment, a manual `@` alias, no extra plugin. `@types/node` was bumped from 20 to 24 because Vitest 5 requires it. The proxy is tested with Next's `next/experimental/testing/server` helpers.
- **P1.11 npm 11.20 install scripts:** npm no longer runs install scripts unless approved, and it skipped three esbuild postinstall scripts. We did not approve them: tsx, drizzle-kit and Vitest work without them, because esbuild's binary arrives as an optional dependency.
- **P1.12 check:keys:**
  - Mistral: only chat-capable models are listed.
  - Gemini: the key goes in the `x-goog-api-key` header (the docs example puts it in the URL).
  - Cal.com: event types need `cal-api-version: 2026-06-12`.
  - Error text is scrubbed of every known secret value before printing.

**Known issues:**
- Login has no rate limiting. That is acceptable for one shared demo login; revisit in phase 6.
- The toast container is mounted but not used yet.
- The logout smoke test calls the server action directly, because a test without JavaScript cannot open the menu.
