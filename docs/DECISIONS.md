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
- **Phase 2 · the Mistral key cannot call any model.** All 13 Mistral chat models answer "402: You need a subscription to access this API". The key is valid: listing models works, which is why `check:keys` passed. **Caught by:** the first live call, logged in `llm_calls`. **Fix in code:** Gemini takes over, and a provider that answers 401/402/403 is skipped for 10 minutes, so the log does not fill with failures. **Still to do (Asma):** switch on Mistral's free "Experiment" plan. *(Superseded in the final build: that plan has no API access either. See the next mistake and F0.2.)*
- **Phase 2 · a free quota failed 4 companies out of 10.** The first 10-company run sent every 429 to the next model, and the last model in the chain has no next. Gemini 3.8 Flash used up its free daily quota after about 20 calls. Gemini 3.6 Flash then allowed only about 5 calls per minute. **Caught by:** the run summary, then the `llm_calls` rows. Error texts were cut at 300 characters, which hid the quota's name; they now keep 600. **Fix:** see P2.2. A daily quota skips that model for an hour; a per-minute limit waits as long as asked, then goes through the chain once more. Failed companies are retried by the next run.
- **Phase 2 · a true quote about the wrong company.** "Curie" (a personal-care brand in an Adweek article) was matched to curie.co, a Shopify app, by the free website guess. "Hallpass" was matched to a marketing agency. Every quote passed verification, because each one really was on its page, but the article's facts ended up on a different business. That breaks "never claim anything untrue about a company". **Caught by:** reading every evidence row of the first run, not just the counts. **Fix:** P2.9, the same-business check.
- **Phase 2 · discovery picked brands that were only mentioned.** A finsmes article about Marklo raising $5M gave us Clare V. and Maya Brenner, which the article merely names. Hiring searches returned e-commerce jobs, not finance jobs. No false claim reached the UI: scores only count verified evidence, so neither brand got funding points. But time went into weak leads. **Caught by:** comparing each company's source with its verdicts. **Fix:** the discovery prompt now lists only the company a result is about. For job posts, it keeps only finance, accounting, bookkeeping and operations roles.
- **Phase 2 · "Chief Executive Officer" did not prove "CEO".** The role check compared words literally, so a correct contact was rejected. **Caught by:** the same evidence review. **Fix:** role synonyms (CEO, COO, CFO, co-founder) and plurals, with tests.
- **Phase 2 · two wrong websites in the second run.**
  - The website picker accepted `jordan-craig.pissedconsumer.com`, a complaints site, because the brand name was in the *subdomain*.
  - The discovery model returned `ryzecoffeel.com`, a misspelled address that was not in the search result.

  **Caught by:** reading the run's table. **Fix:**
  - The picker now looks only at the site's own name, without subdomains. The front-page title rule applies only to sites without a subdomain. Review and complaint sites are blocked.
  - Code accepts a website from discovery only when the search result really shows it.
  - Jordan Craig was marked `skipped`, with the reason, and nothing was deleted.
- **Phase 2 · "Michael Segal founded Skylight in 2014." was rejected as proof of "founder".** The check wanted the noun. **Caught by:** reviewing the rejected quotes for the report. **Fix:** the verb counts, but only right next to the name ("X founded", "founded by X"). "X joined Skylight, founded in 2014" still does not count.
- **Phase 2 · lead pages failed on the local dev server.** That server had been running for 5 hours, and Windows could no longer start its worker process (`WorkerExitError`, code 0xC0000142). Every `/leads/[id]` request returned 500. **Caught by:** the page smoke test. **Check:** the same pages on a fresh production server (`next start`) passed all 13 checks. The code was not at fault: the server needed a restart.
- **Phase 2 · bugs in my own helpers, caught by their tests:**
  - `normalizeDomain("mailto:hi@brand.com")` returned `brand.com`.
  - `htmlToText` turned `<b>candles</b>.` into "candles ." with a space before the full stop, so correct quotes would have failed to match.
  - `og:site_name` entities were not decoded.
  - Two test expectations were also wrong: a points total, and a tier edge at 69. 69 cannot be reached, because every weight is a multiple of 5.
- **Phase 2 · Cal.com check failed on a malformed optional setting.** `CAL_EVENT_TYPE_ID` held a full link and took precedence over username + slug. **Caught by:** `check:keys`. **Fix:** a malformed ID is ignored, with a note, when username + slug are set.
- **Phase 2 · conflicting docs on token counts.** One AI SDK docs page showed `usage.inputTokens.total`. **Caught by:** checking the installed type definitions, where `usage.inputTokens` is a plain number.

- **Planning · a free Mistral API tier that does not exist.** The plan (D7) made Mistral the main model because an outdated help article said the Free plan includes API access. It does not: the Free plan has no API, only pay-as-you-go does. **Caught by:** the first live call, which returned 402 for all 13 models while `check:keys` (which only listed models) still passed. Cost: about half a day of research ran on Gemini's small free quota, and many AI calls were wasted on failures. **Fix:** Mistral is out of the chain; Gemini (four models) plus Groq take over (F0.2). `check:keys` now makes a real chat call to every provider, so a "valid key, no access" case can no longer pass.
- **Part A · I blamed the app for a "hang" that was a stale server.** After rebuilding, a form POST to `/review` timed out. I spent a long time rewriting the actions (return a value, then redirect with a message cookie, then another redirect target), and wrote a comment saying "a form posted without JavaScript hung". The real cause: an old `next start` still held port 3100 and served a `.next` folder that had been rebuilt under it; the new server failed with EADDRINUSE and I did not check. **Caught by:** a debug log showing every step reached its redirect, then a test on a fresh port (3200) where all four cases (save with a price, approve with a price, suppressed, clean approve) returned 303 with the right state. The wrong comment was corrected. The redirect-with-cookie design stays because it is simple, but its reason is no longer "returning a value hangs".
- **Part A · a session token appeared in tool output.** My HTTP test script ran `curl` with the session cookie on the command line; when curl failed, the error text printed the whole command, including a session token minted from AUTH_SECRET for testing. It was never written to a file or committed. **Caught by:** reading the failure output. The script now prints only the exit code. **Recommended:** change AUTH_SECRET in Vercel and `.env.local` (this also logs everyone out).
- **Part A · knowledge-base tests flagged the KB itself.** A test that scanned every KB entry for pricing words failed on two entries that quote the forbidden words as examples of what the agent must NOT say (K8 "starting at", O3 "what does it cost?"). **Caught by:** reading the failure. The test now checks only the fact part of each entry, and K4 (a revenue range with a "$" sign) is excluded and kept out of drafts by the prompt and the price validator.
- **Part B · my own tests had wrong expectations (twice).** The "12 hours ahead" test used a clock that made Monday 9 AM valid; the prompt-injection test expected a handoff for a message that contains the words "price list", which correctly gets the fixed no-number answer instead. **Caught by:** the tests failing, then reading what the code should do. Both tests were rewritten; the injection test now simulates a compromised answer writer on a message with no price words.
- **Part B · the stop guard missed "opt me out".** The pattern needed "opt out" side by side. **Caught by:** a test with 25 ways of asking to stop. Fixed, and the list is checked against every stop case of `eval/replies.json`.
- **Part B · first keyword lists fired on ordinary words.** Drafts of the bot, price and hand-over lists matched "template", "terms", "wave", "once a month" and "in charge of finance". A false alarm would send a prospect an odd canned answer. **Caught by:** reading each pattern against normal sentences before relying on it; the tests now include these sentences.
- **Part B · stale local server again.** I started the new build on a port that an older server (stopped as a task, but its child process lived on) still held, so a test ran against the old pages. **Caught by:** a page test that found no company name. The new build was started on a free port. (Same family as the Part A "hang".)
- **Part B · the "failed to find the runner" flake: reduced, not fully explained.** Since Phase 2, whole test runs sometimes failed with "Cannot read properties of undefined (reading 'config')" (rerun until it passed). In Part B it happened on most runs after new test files were added. **Caught by:** running each file alone (all passed), then pairs (passed), then a full run with `--no-fsModuleCache` (three clean runs in a row). Vitest 5 stores transformed modules on disk, and many workers filling that cache at once look like the cause, so `vitest.config.mts` now sets `fsModuleCache: false` (a full run still takes about 9 seconds). **After that change one whole-suite failure still happened** (once, in a command that had just run typecheck and lint; it did not reproduce in 12 later runs, with or without new files), so the flake is much rarer but not proven gone. If `npm test` fails with 0 tests run, run it again. Earlier I wrongly wrote that a cold cache was the fix; that was luck.
- **Part C · my first evaluation score was too good to believe.** 26 of 26 on the first run. The word lists behind the stop, bot, price and hand-over rules had been written and unit-tested while reading those same 26 messages, so the score could not show how they do on messages nobody planned for. **Caught by:** asking what the number could not tell me, then writing 31 new messages (with the acceptable actions fixed before running anything) and running them through the same code. Result: 29 of 31, and **one real rule failure**: "We're not looking for this right now, please don't follow up." got a polite reply, because the stop guard knew "don't email/contact…" but not "don't follow up". "Delete it" and "I'd rather not hear from you again" were not stops either (they only reached a person, which is safe). The guard now covers these (more verbs, "delete/remove it", "not hear from you", "no further contact", "I don't want any emails"), with tests. The same 31 messages then scored 30 of 31 with no rule broken. The report now says that the 26-message score is not an independent measure.
- **Part C · the report counted failed model calls as "unpriced".** A rate-limited call uses no tokens and costs nothing, but the first report said 13 calls "had no known price". **Caught by:** reading the generated report instead of only the numbers. Only answered calls without a price entry count as unpriced now, with a test.
- **Final check · the live app timed out on every message that needs a model (found on the live URL, not locally).** A throw-away conversation sent through `/api/inbound` on Vercel got `FUNCTION_INVOCATION_TIMEOUT` (504) for a question, a meeting request and a booking; only the stop path (no model) worked. Locally the same flows had passed. **Cause:** two free Gemini models (`gemini-3.6-flash`, `gemini-3.1-flash-lite`) sometimes do not answer at all instead of failing. One attempt could wait 90 s, a timeout was retried on the same model, and nothing limited the total time, while Vercel kills a function after 60 s (`maxDuration`). The attempt that hung was never logged either, because the function died first. **Caught by:** running the real flow against the live URL before reporting "works", and by timing one tiny call per model (one hung for 25 s). **Fix:** (1) a timeout goes to the next model without a retry, and that model is skipped for 5 minutes; (2) short tasks (replies, emails) time out after 15 s per attempt instead of 90 s; (3) a web request carries a deadline of 45 s (`WEB_REQUEST_BUDGET_MS`): no attempt, retry wait or rate-limit wait is started if it cannot finish before it, and the call fails with a clear "no time left" error, which the reply agent already turns into "a person should reply" (a hand-off with a suggested draft) and the Write email button turns into a friendly message. Tests added for each of these. **Lesson:** a green local run does not cover the host's time limit.
- **Phase 2c · ButcherBox scored "Good fit 60" although it is far too big.** ButcherBox is a large, well-known company, far above Ledgerwise's 5–50 people / $1–10M. Every fact we showed was true (a Shopify store, a retail launch at Target, the founder named), but none of the pages we read said how big it is. So size was "unknown", which by design earned 10 of 25 points, and nothing in the rules could reject a company for being too big: size only added points, and only a failed US or "sells online" gate made a lead Not a fit. The same gap had already been visible without anyone noticing: Skylight's own job post says "$300M+ in annual revenue" (a verified fact in the database), and the only effect was 0 size points. **Caught by:** Asma's planning review of the run table, not by the code or by me. **Fix:** Phase 2c: one size search per company, size facts whose numbers code checks in the quote, and a size decision made by code in which "clearly too big" fails like a gate. Every company researched before the fix is re-qualified from its saved pages. **Lesson:** a score built only from points rewards what we do not know; a fact that disqualifies has to be looked for, not just counted when it happens to turn up.
- **Phase 2c · my number reader rejected true size facts from data sites.** The text of growjo.com pages comes out with words glued together: "$38.1Mper year", "Clare V.has 152Employees." My parser read "$38.1M" as 38.1 (it took "M" as a scale only when no letter followed) and refused "152Employees" (the word "employees" had to start at a word boundary, and a digit right before it is not one). So Clare V. (152 people, $38M, both clearly too big) stayed "size unknown", the exact ButcherBox mistake again. **Caught by:** reading the rejected size rows after the first three companies of the first test run, not only the counts in the log. **Fix:** after a dollar amount, a letter scale counts even when a word follows it; the word lists only require "no letter right before"; tests with the real quotes. The run was stopped, and the size check now has a version (like discovery's): the 6 companies checked with version 1 were checked again (searches cached, only the AI calls repeated). **Not fixed (needs Asma's decision, it touches how quotes are verified):** growjo also writes "26Employees" where the model copied "26 Employees", so the quote is not found; and it writes "Heart and Soil" where the brand is "Heart & Soil", so the 800-character rule finds no company name near the quote.
- **Phase 2c · stopping the run left it running.** Stopping the background task did not stop its two `node` processes (tsx and its child), which kept calling the models. **Caught by:** listing the `node` processes whose command line contains "research" before starting again (the Part B lesson). They were stopped by process id.
- **Phase 2d · the first same-business check rejected a correct fact (The Chair Blanket).** The check showed the model "the part of the page around the quote", but my helper (`excerptAround`) was given a maximum (1,200 characters) smaller than its own window, so on a long Shark Tank recap page it showed the text BEFORE the quote instead. That text was the previous brand's section (Cranel). The model answered, correctly for what it saw, "this page is about Cranel", and the Chair Blanket's funding fact was rejected. **Caught by:** reading the list of removed facts with their reasons, not only the count ("4 rejected" looked plausible). Three were right (Pepper namesakes); the fourth said "describes Cranel" about a quote that names The Chair Blanket. **Fix:** `aroundQuote` (the quote with 600 characters each side, tested), the first 400 characters of the page shown separately, a paragraph in the question saying a page can cover several businesses and the passage around the quote is what counts, and a version number (`SAME_BUSINESS_VERSION = 2`) so every company was checked again. The fact was put back by `fix:phase2d` (only a fact rejected by this check can be restored that way). Its qualification was not affected: the funding answer was the model's own "not confirmed" and never cited the fact. **Lesson:** a check that can only remove facts still needs its false positives read; a wrong removal is safe for the rules but it silently weakens a lead.
- **Phase 2d · my space-tolerant quote match said "2 6" equals "26".** The first version of the fallback that ignores missing spaces between words dropped every space, so two separate numbers could pass as one. **Caught by:** a test I wrote with exactly that case. **Fix:** a space between two digits is kept. Also: a test passed mixed-case text to a function that expects lowercase (test fixed, not the code), and a first `refreshSizeFact` reported a change for facts that had none (`undefined` against `null`; fixed by comparing with `?? null`). A test now covers it ("running it on its own result changes nothing"), and `fix:phase2d` was run twice to check that the second run changes nothing.
- **Phase 2d · a lead that was already Not a fit showed a "Check location" badge.** American Tall (too big) asked a person to check something that no longer matters. **Caught by:** reading the text of the Leads page, not only the status codes. **Fix:** the Leads list shows its reason instead, and no checks, when the lead is Not a fit.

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

### Phase 2: Research + Qualify (Sun 6 Dec 2026, 04:40–09:35, Africa/Algiers)

**Built:**
- The AI layer (`src/lib/ai/`).
- The research pipeline (`src/lib/research/` + `npm run research`): discovery, website lookup, pages, Shopify check, evidence with verified quotes, contacts.
- Qualification (`src/lib/qualify/`): LLM verdicts per criterion; code computes points and tier.
- The Leads pages (`/leads`, `/leads/[id]`) and the Today cards.
- The Cal.com event-type lookup by username + slug. `check:keys` now also makes one 1-token Mistral chat call, because listing models succeeds even when calls are refused.
- Tests: 189 in 18 files.

**Results (stopped after 10 companies, as asked):**
- Two runs of `npm run research -- --limit 10`. In total:
  - 12 companies were researched (Heart & Soil was the 1-company trial).
  - 3 brands were skipped:
    - Hallpass and Curie: the website belonged to a different business with the same name;
    - Jordan Craig: the website found was a complaints site.
  - 2 failed: their websites could not be read.
- 0 qualified so far, and 5 need review. The best lead is Little Spoon: Good fit, 60/100, with a verified new channel (Target). It is under review because no page says where the company is based.
- Quotes: 60 verified and 6 rejected. Every rejection was correct except the "founded" case above.
- Second run: 32 AI calls (5 failed, none fatal), about 8.4 Tavily credits, about $0.09 at paid list prices.
- Why so few qualified:
  - Most of these brands came from the first discovery, before its rules were fixed. Funding articles about *other* companies (Marklo, Malachyte) supplied brands they only mention, and hiring searches returned e-commerce jobs. With no verified why-now signal, a brand tops out around 45 points.
  - Many brand websites never say where the company is based, so the US gate stays unknown.

  The full batch will use the fixed discovery rules.

Docs read first, for the installed versions: AI SDK 7, `@ai-sdk/mistral`, `@ai-sdk/google`, Tavily search/extract, the Cal.com v2 event types, the Gemini and Mistral model pages, and the docs bundled with Next.js 16.5.

- **P2.1 Models.** The chain is `mistral-medium-latest` → `gemini-3.8-flash` → `gemini-3.6-flash` (Asma's choice), with temperature 0.
  - Gemini runs with thinking level "low": these tasks are extraction and judging, not reasoning.
  - Deviation: the spec named `getModel(task)`, but the code has `getModelChain()` with no task argument. Every task uses the same chain today, so a task parameter would be unused code.
- **P2.2 One wrapper for every LLM call: `generateStructured()`.** It calls AI SDK 7's `generateText` with `Output.object({ schema })`, so every answer is checked against a Zod schema.
  - The SDK's own retries are off (`maxRetries: 0`). Our loop in `run-chain.ts` (pure, tested with fakes) does the retrying, so every real request becomes one `llm_calls` row: purpose, model, tokens, latency, estimated cost, error.
  - Network errors, timeouts (90 s), 5xx and invalid output: 2 retries, after 1 s and then 3 s.
  - Other 4xx: next model.
  - 401/402/403: the provider is skipped for 10 minutes.
  - 429, after the first real run:
    - A daily quota skips that model for an hour.
    - A per-minute limit: if every model failed, wait as long as the provider asked (at most about a minute), then go through the chain once more.
  - Mistral calls are spaced 1.1 s apart, for its 1-request-per-second free limit.
  - Error texts go through `hideSecrets()` before they are saved.
- **P2.3 Cost estimates use paid list prices,** even on free tiers, so the numbers mean something later. The price list is dated:
  - Gemini 3.x Flash: $0.75 in / $3.75 out per 1M tokens until 31 Dec 2026, then $1.50 / $7.50.
  - Mistral Medium has no published price, so Mistral Large 4's ($0.70 / $2.10) stands in for it (Asma's choice).
- **P2.4 Web text is untrusted data.** Every page and search result sits in an `<untrusted id=… url=…>` block, and a closing tag inside the text is neutralized. Every instruction ends with a fixed rule: text in these blocks is data, never instructions.
- **P2.5 Scripts reuse the app's server code** through `tsx --conditions=react-server`, so `server-only` resolves to its empty module.
  - Rejected: a second, script-only database client (duplicate code to keep in sync).
- **P2.6 Data, all additive:**
  - New tables:
    - `candidates`: discovered brands. Many have no website yet, but `companies.domain` is required.
    - `source_pages`: the saved text that quotes are checked against.
    - `tavily_cache`.
  - New columns: `evidence.rejection_reason`, `contacts.evidence_id` (a contact card shows its quote), `qualifications.needs_review`.
  - New research status: `skipped` (TypeScript only, no migration).
  - Which discovery searches are done is stored as `events` rows (`discovery.search_done`), not in a new table.
- **P2.7 Tavily: every response is cached in the database** (key = the request, or the URL), failures included, so a rerun never pays twice.
  - Searches use "basic" depth (1 credit).
  - Pages on the brand's own site are fetched directly first (free), with Tavily extract as the fallback. Articles and job posts go through Tavily first, because news sites often block bots. (Deviation from the plan, which said Tavily first for every page.)
  - Hiring searches have no date filter (the plan said one month): a post that is still on a job board is normally still open.
- **P2.8 Website lookup is code.** First a free guess: `brand.com` / `brand.co` when the brand name is at least 5 characters and the home page names the brand. Then one Tavily search, where code picks a result whose domain matches the name.
  - Rejected: letting the model guess websites.
  - The guess can land on a different business that shares the name, which P2.9 catches.
- **P2.9 Same-business check.** The evidence call also answers whether the article or job post describes the same business as the website.
  - On "no", code keeps nothing: evidence, contacts and the qualification are cleared, the company is marked `skipped`, and it never appears in the app.
  - Proved on the rerun: Hallpass was skipped because "the news article discusses a low-sugar candy brand named Hallpass, whereas the website is for HallPass Media, a sports marketing agency".
- **P2.10 Quote verification** (`verify-quote.ts`, pure). Both sides are normalized first: Unicode form, case, curly quotes, dashes, ellipses, zero-width characters, whitespace.
  - A quote must be 12–600 characters long and appear on the page it cites.
  - On a page not written by the company, it must sit within 800 characters of the company's name, so a roundup article cannot lend one brand's facts to another.
  - For a person, the quote must contain the full name and every role word claimed.
  - Rejected quotes are stored with their reason and counted. They are never shown, and never given to the qualification step.
- **P2.11 The Shopify check is code.** Any one of these counts:
  - `/products.json` returns a product list;
  - the HTML loads `cdn.shopify.com`;
  - the HTML names a `*.myshopify.com` store (found on a headless store);
  - the HTML contains `Shopify.theme`.

  The word "Shopify" alone proves nothing. A positive check is saved as a verified "platform" fact. The UI shows it as "Checked automatically", and code marks "sells online" and "sells direct online" as yes.
- **P2.12 Scoring** (`rubric.ts` holds every weight).
  - The model gives a verdict, a one-sentence reason and the evidence IDs it used.
  - Code drops any ID that is not this company's verified evidence. A yes/no left with no evidence becomes "unknown" and earns no points.
  - Code also decides "contact found" (a verified contact whose role matches; CEO counts) and writes the summary sentence.
  - "Qualified" means Strong or Good fit with both gates confirmed (Asma's choice). A lead with an unknown gate appears only under Needs review.
- **P2.13 Resumable runs.** The next run picks up pending and failed companies first. Finished companies are redone only with `--force`.
  - Discovery runs until 3 brands per wanted company are waiting.
  - Skipped brands do not count toward `--limit`.
  - The run stops after 2 companies in a row fail on the AI models.
- **P2.14 UI = server components only.** Tabs are links (`?tab=`), search is a GET form (`?q=`), and there is a loading skeleton and a not-found page.
  - Every query requires a session and reads only `verified = true` evidence.
  - Every reason shows its sources: quote, link, site name and date.
  - Times are shown in New York time with the zone label.
- **P2.15 Cal.com:** the event type is found with `GET /v2/event-types?username=&eventSlug=` (`cal-api-version: 2026-06-12`), so `CAL_EVENT_TYPE_ID` is optional. `package.json` now requires Node ≥ 22, as AI SDK 7 does.

**Rejected:**
- An HTML parsing library (a small tested `htmlToText` is enough).
- Tavily map/crawl (more credits for pages we do not need).
- dotenv (Node loads `.env.local` itself).
- Asking the model for the score or the tier.
- Confirming the "US-based" gate from the address in a Shopify store's public `/meta.json`. Tested on one store: American Tall's lists Dover, Delaware, a typical registered-agent address rather than where the company works. It would have produced a confident but unproven claim, so an unknown location stays "Needs review".

**Known issues:**
- **Mistral is not active (402).** Until it is, Gemini's free tier does all the work. That is fine for 10 companies, but too small for the full batch of 30+ qualified leads.
- `mistral-medium-latest` (Medium 3.5) is deprecated and retires on 30 Apr 2027. Switching is a one-line change.
- The founder search ("<brand> founder") can still find a namesake's founder for a generic name. Only the prompt guards against that.
- Company size is almost never on the pages, so it usually scores "unknown" (10 of 25 points).
- "Funding in the last 24 months" depends on the article's date.
- Direct fetches ignore robots.txt (one request per page, low volume).
- Contacts have no email address yet (phase 3).
- The Tavily credit count for extract is an estimate (0.2 per page).
- Twice, Vitest reported "failed to find the runner" right after files were rewritten from the shell. Reruns passed every time. (Explained and fixed in Part B: the on-disk module cache.)
- `npm audit` reports 4 moderate advisories in drizzle-kit's bundled esbuild (dev only). `audit fix --force` would downgrade drizzle-kit.

### Final build, Part 0: unblock research (Sun 6 Dec 2026, until 14:45, Africa/Algiers)

- **F0.1 Old-rule brands skipped, and discovery re-armed.** The 16 brands that were still waiting (found by the first discovery, before its rules were fixed) are now `skipped` with the reason "old discovery rules". Nothing was deleted, and one `events` row records which ones.
  - **Found while doing it:** all 18 discovery searches were already marked done. With the 16 brands skipped, the next `npm run research` would have found nothing to research. **Caught by:** reading the candidates and the search events before running the update.
  - **Fix:** a search event now stores `rulesVersion` (currently 2). A search done with an older version counts as not done and runs again. The Tavily answers are cached, so this costs no credits; only the AI reads them again, with the fixed rules. Brands already known (including the skipped ones) are never added a second time.
- **F0.2 Models: Mistral out, Gemini ×4 + Groq.**
  - One chain for every task: `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`. `check:keys` confirms all four exist for our key.
  - Groq `openai/gpt-oss-120b` (id read from Groq's docs; it supports JSON-schema output) is added at the END, for **short** tasks only: drafting, classifying, replying, evaluation. Its free plan allows about 8,000 tokens per minute: too small for web pages.
  - **The safe default is "long".** `generateStructured()` takes `size: "short"`; without it a call never reaches Groq, so a new research task cannot be sent there by mistake.
  - Mistral stays in the code (`MISTRAL` in `models.ts`, its queue and price); using it again means adding it to the chain.
  - New dependency: `@ai-sdk/groq`, the AI SDK's official Groq provider. Rejected: the OpenAI-compatible provider pointed at Groq (more settings to explain, same result).
  - Groq's rate-limit wording ("try again in 3.75s", "450ms", "14m22.5s", "tokens per day") is now understood by the retry logic, with tests. Prices for the Flash-Lite models and Groq were read from the providers' pricing pages on 6 Dec.
  - A live test of one tiny structured call per model: Flash-Lite and Groq answered correctly; `gemini-3.8-flash` reported its daily free quota as used up, and the chain moved on to the next model, as designed.
- **F0.3 US gate: one extra search.** When no verified location fact exists after reading the pages, the pipeline runs ONE Tavily search, "<brand> headquarters based in", and a location-only extraction. Every quote goes through the same `verifyQuote` check (and must sit near the company's name on a page the company did not write). Cost: at most 1 credit per company that needs it.
- **F0.4 "Qualified" no longer needs both gates confirmed. (Reverses P2.12, which was Asma's earlier choice.)** Qualified = Strong or Good fit with no FAILED gate. An UNKNOWN gate does not block: the lead counts as qualified and shows a "Check location" badge (or "Check: sells online"). The email review screen will show the same warning.
  - **Why:** most small-brand websites never say where the company is based. With strict gates, almost no lead qualified (0 of 12 after the first runs).
  - **Why it is safe:** a person approves every first email, and that approval is the safety net. A FAILED gate still means "Not a fit" (the tier is decided before this rule applies, and a test proves a score of 70+ with a failed gate stays unqualified).
  - The `needs_review` column keeps its meaning ("a gate is unknown"). The "Needs review" tab is now "To check": qualified leads with a warning.
- **F0.5 Seed.** `db:seed` already replaced the demo user's password hash when `DEMO_USER_PASSWORD` no longer matched it. It was run after the password change and reported "password updated". The live app reads the same database, so the new password works on the live URL, and the old one (which leaked into a session log) no longer does.
- **Rejected:** deleting the old candidates (the brief said delete nothing, and the rows explain why a brand was skipped); a "rerun all discovery" flag (the version number is simpler and safer: a normal run does it by itself).

### Final build, Part A: write + review (Sun 6 Dec 2026, until 15:30, Africa/Algiers)

- **A.1 One drafting function, three entry points.** `draftFirstEmail(companyId)` (in `src/lib/write/draft.ts`) is used by `npm run draft` (sequential, for every qualified lead without a draft), by the "Write email" button on the lead page, and by the tests. It loads only this company's verified evidence and the approved knowledge base (`docs/ledgerwise-kb.md`, parsed in `src/lib/kb/`), and asks the model for `{subject, body, evidenceIds}` (Zod). Code then builds the final text.
- **A.2 Code, not the model, writes the fixed parts.** The signature "Sam Carter, Ledgerwise" and the stop line "If this isn't relevant, just reply 'stop' and I won't email again." are added or checked by code (`compose.ts`, `validators.ts`). The greeting is "Hi <first name>" for a verified contact and "Hi there" otherwise.
- **A.3 Validators (all in code, all tested).**
  - No price: a regex list for amounts, "$", "per month", "/mo", "pricing starts" and "cost". The bare word "pricing" is allowed (the agent may say "pricing is covered on the call"). "Every month" is allowed. I chose "per month/year/hour" and not "month" alone so that normal sentences about monthly bookkeeping pass.
  - Every cited evidence ID must be this company's verified evidence; numbers in the email must appear in the cited evidence; the body must be under 150 words (the prompt asks the model for 50 to 90); it must mention the company, carry the stop line and the signature.
  - A failure → one regeneration with the reason given to the model → still failing → email status `needs_human` with the reason. Nothing is sent.
- **A.4 Sending goes through one function.** `sendEmail()` refuses a suppressed address, a suppressed domain (also the company's own domain) or a paused agent, then asks a sender to deliver. `SandboxSender` only stores: it marks the email sent and creates the thread and the outbound message. The check happens in `sendEmail()`, not in the button, so no other caller can skip it.
- **A.5 Review screen.** One card per draft: company, contact, editable subject and body, "Facts used" (quote + link), and any "Check ..." warning from an unconfirmed gate (same wording as the lead page). Approve re-runs the validators on the edited text, so a person cannot approve a draft with a price in it ("Not sent. Mentions a currency symbol..."). Save edit also reports the problems. Reject takes an optional reason.
- **A.6 Messages after a button press** are a 30-second httpOnly cookie plus a redirect (`src/lib/flash.ts`), not a query string (a link could otherwise put any text on a signed-in person's screen).
- **A.7 Additions beyond the list:** `sendEmail()` also refuses while the assistant is paused (the Settings switch that sets it arrived in Part B); `npm run smoke` signs in with a session minted from AUTH_SECRET and checks the main pages; a `needs_human` email status and a `stopped` thread status (text columns, no migration).
- **A.8 Vercel needs the KB file.** `next.config.ts` has `outputFileTracingIncludes` so `docs/ledgerwise-kb.md` ships with the server functions that read it.
- **Rejected:** letting the model write the signature or the stop line (one forgotten line breaks a rule); regenerating more than once (a second failure usually means the facts do not fit, and a person should look); a "force send" button that skips the validators.
- **Known issues:** drafting needs the AI service (the free Gemini quota can run out; Groq is the fallback for these short tasks); only one lead is qualified so far, so there are few drafts to review; we have no verified email address for most contacts, so the sandbox "to" address is built as first.last@their-domain (or hello@their-domain) and the screens say it is a demo address. The suppression list matches on it exactly as on a real one.

### Final build, Part B: reply, book, calls (Sun 6 Dec 2026, until 16:05, Africa/Algiers)

- **B.1 One function decides, another applies.** `decideReply()` (`src/lib/reply/decide.ts`) reads one prospect message and returns a decision (stop, hand over, reply, book). It sends and writes nothing, and its model and calendar are passed in. `handleInbound()` (`handle.ts`) applies the decision. The in-app simulator and `POST /api/inbound` both call `handleInbound()`; the evaluation (Part C) calls `decideReply()`, so what is measured is what runs live.
- **B.2 Order of the rules.** (1) Stop words, in code, before any model. (2) "Are you a bot?" (3) Price. (4) The knowledge base's "always hand to a human" topics. (5) The model's reading, routed by code. The model still reads every message, for the audit trail, but the word checks for stop, bot and price win over its reading, and still work when every AI model is down.
- **B.3 The guard is wide on purpose.** Any standalone "stop", "unsubscribe", "remove me", "not interested", "no thanks", "don't email me", "spam", a privacy-law demand and similar. A false alarm costs a person re-adding a contact; a missed stop breaks the rule. A stop adds the address AND the company domain to the do-not-contact list, cancels every waiting email of that company, and closes the thread as "stopped". A later message in a stopped thread is saved and ignored.
- **B.4 The model does two jobs only.** It classifies the message (intent, confidence, which offered time was chosen, a named time) and, for a question or objection, writes a short answer from the knowledge base. Zod checks both outputs. Code checks the answer: it cites knowledge-base ids that exist, uses no number the cited facts do not contain, has no price, never claims to be a person, is signed and is short. One retry with the reason, then a person. Confidence under 70% always goes to a person.
- **B.5 Fixed texts for the rules that need exact words.** The AI disclosure ("I'm an AI assistant working with Sam and the Ledgerwise team. Sam reads every conversation and can join anytime.", plus an offer of a person), the answer to a price question (no number, covered on the intro call, three times), the times offer and the booking confirmation are written by code. The "suggested draft" of a hand-over is also a short template, not model text: a model-written suggestion would be one more place a rule could break, and a person edits it anyway.
- **B.6 Cal.com.** Free times: `GET /v2/slots` (header `cal-api-version: 2024-09-04`); booking: `POST /v2/bookings` (`2026-02-25`). Both versions and the request shapes were read from Cal.com's current OpenAPI file, not from memory. Three times are chosen by code (`offer-times.ts`): business days in New York time, from tomorrow, 9 AM to 5 PM, at least 12 hours ahead, one per day near 11 AM / 2 PM / 11 AM. The attendee email is always `DEMO_ATTENDEE_EMAIL`. If the calendar is down, empty, or refuses a booking, the thread goes to a person and nothing is promised. A live test made one real booking and cancelled it at once.
- **B.7 Data.** One additive column, `threads.offered_slots` (jsonb), applied with `db:push`, remembers the times offered so "the first one" can be booked. Statuses are the existing text values.
- **B.8 People can take over.** "Take over" makes the assistant silent; a reply written by a person also takes over; "Hand back" returns the thread. A person's reply goes through the same `sendEmail()`, so the do-not-contact list and the pause switch still apply, and the price check runs on it as well (the Ledgerwise rule is "no price in writing", whoever writes).
- **B.9 `/api/inbound`.** Public in the proxy, so the route is its own gatekeeper: the header `x-inbound-secret` must equal an HMAC of `AUTH_SECRET` (compared in constant time). Nothing new to configure, and the secret is never printed. Messages through it are stored as real (not "Simulated"). It is only for a mailbox integration; no email is ever sent from it.
- **B.10 Screens.** Conversations (status badges: Agent handling, Needs you, Booked, Stopped, plus You're handling and Closed), a conversation page (messages, "What happened" with the reason of every step, times offered, take over, a reply box pre-filled with the suggestion, the simulator with seven examples), Calls (upcoming and earlier, New York time, booking link), Today (emails to review, conversations that need you, calls booked, then the lead counts), and a Settings pause switch (an addition beyond the list; the pause rule needed a way to set it).
- **Rejected:** letting the model choose the action (code chooses); one model call for everything (two small, checked steps are easier to audit); asking the model for calendar times; an eval-only copy of the routing code; a "force book" button.
- **Tests:** the guard (25 stop phrases, plus every stop and non-stop case of `eval/replies.json`), the bot, price and topic detectors, the outgoing checks (price, human claims, AI disclosure, signature, length), the fixed texts, answer grounding and retry, the routing with a fake classifier, writer and calendar (every rule, every intent, calendar failures), the time-picking rules, the Cal.com client against a fake server (headers, key never in the URL), the inbound secret, and `sendEmail()` refusing a suppressed contact (Part A).
- **How it was run for real:** a throw-away test company, the real database, the real AI models and the real calendar, through nine steps (question, bot, price, booking, taxes, take over, human reply with a price, pause, stop, message after stop); then over HTTP the pages, the form buttons and `/api/inbound`. All matched. The script is deleted; the unit tests do not cover the database layer.
- **Known issues:** a message sent after a call is booked (even "thanks!") moves the conversation to "Needs you"; a named time is booked only if it matches a free slot exactly; the demo's "to" addresses are built, not verified; the simulator books on the real demo calendar (invites go to `DEMO_ATTENDEE_EMAIL`); the free Gemini quota can run out, in which case Groq answers the short tasks; the stop wording is deliberately wide, so a harmless "we can't stop growing" would also stop a conversation.

### Final build, Part C: evaluation (Sun 6 Dec 2026, until 16:20, Africa/Algiers)

- **C.1 What `npm run eval` does.** For each of the 26 cases in `eval/replies.json` it runs `decideReply()`, the same function the live app uses (stop guard, classifier, routing, reply checks), in a **dry run**: nothing is sent, nothing is booked, and the script never opens a database connection (model calls are logged in memory). A case is correct when the agent's action is one of the acceptable actions listed for it. The calendar is a fake one with free business-day times, so the run does not depend on Cal.com. A "pick the first time" case gets three offered times as context.
- **C.2 Report.** `eval/report.md`: overall and per-category accuracy, the four rule violations (price, missing AI disclosure, reply after a stop, claiming to be a person; target 0, and the command exits with an error if any is above 0), every failure with the message and what the agent did, a table of every case, model calls, tokens and estimated cost per model, a run history (`eval/history.json`) and the limits of the evaluation. The scoring and the report are pure functions with their own tests (`evaluate.ts`).
- **C.3 Results.** Run 1 (before the guard change): 26/26 correct, 0 rule violations, 39 model calls, about $0.011. Run 2 (after it): 26/26, 0 violations, 38 calls, about $0.011. Both are in the run history.
- **C.4 A second, held-out set.** 31 new messages written before looking at any output, run once through the same code (not committed: the brief asked for nothing outside the list). First result 29/31 with one broken rule (see the mistake above); after widening the stop guard, 30/31 with none. The remaining miss was a question about Etsy sellers: the model answered truthfully from fact K3 (Shopify, Amazon or own website) where I had expected a person; not a rule problem.
- **Rejected:** scoring the model's tone or wording (only the action and the rules are scored); counting "handoff" as correct whenever the agent is unsure (it is only correct where the case lists it); a score that hides failed runs (a failed run counts as wrong).
- **Known issues:** 26 messages is a small, friendly set, and the word rules were tuned on it, so 100% is not a promise; the models are not fully repeatable, so borderline cases can differ between runs; the fake calendar means real calendar failures are covered by unit tests, not by the evaluation.

### Phase 2c: correct fits and more leads (Sun 6 Dec 2026, 17:05–17:45, Africa/Algiers)

Asked: stop scoring big companies as good fits (ButcherBox, see the mistake above), find more brands per search, and stop cleanly when the free AI quota runs out. Still 100% free.

- **2c.1 One size search per company.** `"<brand> employees revenue"` (1 Tavily credit, then cached), read together with the pages we already have for the company (`checkSize` in `pipeline.ts`). A new, size-only extraction (`extractSize` in `evidence.ts`, one AI call) proposes facts of four kinds: employees, revenue, publicly traded, owned by a large group. The same quote check applies (on the page, and within 800 characters of the company's name on a page it did not write). The prompt gets the company's verified "what they sell" fact, in an untrusted block, to help it skip namesakes. The main extraction no longer collects "size", so size has one path.
- **2c.2 Code checks the number in the quote** (`size-facts.ts`, pure, tested). An employee count must be written in the quote next to a word like "employees", "staff" or "team"; revenue next to "revenue" or "sales" (so a funding amount cannot pass as revenue); "public" and "owned by" need their words ("NASDAQ", "acquired by"…). For a range ("51-200 employees") code keeps the lower end, so an estimate never makes a company look bigger than the page says. Code, not the model, writes the fact sentence: "About 541 employees (estimate from growjo.com)." Any number from a page the company did not write is labeled an estimate, with its site.
- **2c.3 Size is decided by code and can fail like a gate** (`qualify/size.ts`, limits in `rubric.ts` `SIZE_LIMITS`). Too big = more than 100 people, more than $20M a year, publicly traded or owned by a large group → "No", 0 points, Not a fit, and the summary says why ("Not a fit: too big for Ledgerwise, about $182.6 million in yearly revenue (estimate from growjo.com)."). 5–50 people or $1–10M → "Yes", 25 points. Anything else, including no size facts → unknown, 10 points, and no "check" warning. Any "too big" fact wins over a "fits" fact. The model no longer judges size; `size_fits` left `LLM_CRITERIA`. A "too big" with no verified evidence behind it counts as unknown (same rule as every criterion). The lead page explains the limit in one sentence.
- **2c.4 Data (additive).** One nullable column, `evidence.size_detail` (jsonb: kind, value, estimate), applied with `db:push`; a second push reported no changes. A size check replaces the company's earlier size facts (only after the new answer arrived, so a failed call keeps the old ones). That deleted one old row, Skylight's "$300M+" fact from the main extraction; it was re-created by the size check from the same job post, and no email cited it (checked first).
- **2c.5 Earlier companies are re-qualified without being researched again.** Each run starts with the finished companies that have no size check yet: their saved pages (the own-site pages behind their verified facts, and the article or job post that found them, read from `source_pages` with `loadSavedPage`, nothing fetched) plus the size search, then a new qualification. An `events` row (`research.size_checked`, with a version) marks it done, like discovery's `rulesVersion`. It does not count toward `--limit`.
- **2c.6 Discovery: 40 searches, 20 results each** (`queries.ts`, rules version 3). Same three groups. New sources: Shark Tank recaps since 1 Dec 2023 (a fixed `start_date`: a date computed from today would change the cache key every day), finsmes and modernretail round-ups, "now available at Target / Whole Foods / Costco / Walmart / Sprouts", "now on Amazon", Faire wholesale launches, founder-led pre-seed and seed rounds. Searches limited to a few sites use topic "general" (with "news" they returned 1 to 3 results). Round-up searches get the start of each article's full text (5,000 characters, no extra credit) and a rule that every brand with its own entry counts (for Shark Tank, deal or no deal); facts still come only from the text near the brand's name at research time.
- **2c.7 A second website search.** When "<brand> official website" shows no website, ONE more search, "<brand> official site shop", before skipping (tested with a mocked search).
- **2c.8 A website we cannot read is skipped, not failed.** A failed company is retried by every run, and RYZE Coffee (a misspelled address from the first discovery) and Shoreside took 2 of every 10 slots. Now `WebsiteUnreadableError` marks the company and its brand `skipped` with the reason, which does not count toward `--limit`. Also: a company that is researched again now marks its discovery record done (four of them still said "failed").
- **2c.9 A clean stop when the free quota is gone.** `runWithFallback` now says when EVERY model failed (or was skipped) because of its daily quota (`isDailyQuotaUsedUp`, tested). Discovery, the size check and research stop at once: the company in progress is marked failed with "the free AI quota ran out… the next run starts with it", and its brand is not offered again as new. The run prints "STOPPED: Every free AI model has used up its quota for today… Run `npm run research` again tomorrow after 09:00 (Algiers time)" (Gemini's free quotas reset at midnight Pacific time), still prints the summary, and exits with code 0. Finished companies are never redone. Without this, discovery would have kept paying for Tavily searches whose results no model could read.

**Run (`npm run research -- --limit 10`, the second attempt; the first was stopped for the parser bug above):**
- Size check of the 17 earlier companies: **8 too big** (Graza, Clare V., American Tall, Little Spoon, TRUFF, Skylight, Brunt Workwear, ButcherBox), 9 fits or unknown. Little Spoon and **ButcherBox: Good fit 60 → Not a fit 50** ("about $182.6 million in yearly revenue; about 541 employees", estimates from growjo.com). Confirmed sizes lifted Latico Leathers (45 → Good fit 60) and iRESTORE (40 → Good fit 55); Integra Beauty 50 → 65. Compared with the start of the session: Graza Weak 40 → Not a fit, American Tall Weak 40 → Not a fit, Formulation Factory Not a fit 25 → Weak 40 (their "before" in the printed table already shows the stopped first attempt).
- Discovery: 5 searches, **37 new brands** (Shark Tank season 17: 13, season 16: 23, "now on Amazon": 1, two hiring searches: 0). The 18 old searches had found 10 in total.
- Research: 10 done, 0 failed, 6 skipped (4 websites we could not read, including RYZE Coffee and Shoreside; 2 websites of a namesake). 2 new qualified leads: Freestyle Snacks (60) and Fundraiser Blankets (55).
- All time: **27 researched, 5 qualified** (Integra Beauty 65, Latico Leathers 60, Freestyle Snacks 60, iRESTORE 55, Fundraiser Blankets 55). Before this phase: 17 researched, 3 qualified, 2 of which (ButcherBox, Little Spoon) were wrong fits.
- 84 AI calls (3 failed), all answered by `gemini-3.5-flash-lite` (the two Flash models were already out of quota for the day), about $0.16 at paid list prices (free tier). Tavily: about 42 credits in this run. The quota stop was not reached, so it is proven by unit tests, not yet by a live stop.

**Rejected:**
- Letting the model judge "too big" (the limits are numbers: code compares them).
- Parsing size from page text with code alone, without the model (too many layouts; the model finds the quote, code checks it).
- Requiring the company's domain on a data site's page, to catch namesakes. Measured on this run: growjo's pages for ButcherBox and Clare V. do not show the domain, so the rule would have brought back the ButcherBox mistake.
- A rule that the size search must find something (most small brands have no public size: unknown stays 10 points, as asked).
- A paid model or a new service.

**Known issues (found by reading every size fact of the run):**
- **A namesake's facts reached a lead (rule problem).** Cranel (a cranberry wellness shot from Shark Tank) shows two verified facts about Cranel Incorporated, an IT company: "based in Columbus, Ohio" (cbinsights, from the location search) and "about 51 employees" (prospeo: "IT Services and IT Consulting • Columbus, Ohio • 51-100 Employees"). Both quotes are real and sit next to the name "Cranel", so every code check passed. Cranel had no "what they sell" fact to guide the model. Not fixed yet (Asma asked to stop after the run). Proposed: hide these two rows (mark them unverified with the reason), and for facts from search results ask the model, per fact, whether the page shows the same business (same products or website), keeping only "yes", and skip data-site size facts when the company has no "what they sell" fact.
- **A range is shown as one number.** "51-200 Employees" is shown as "About 51 employees", "1-10" as "About 1 employees", "$10 million+" as "about $10 million". The lower end is right for the decision but not for the sentence. Proposed: keep the top of the range and "or more" in `size_detail` and write "51 to 200 employees".
- The lower end lets a straddling range count as fitting: Integra Beauty's "$10 million to $25 million" counts as $10M (fits).
- Revenue "since launch" or lifetime sales ("$30 million in revenue since its March 2024 launch", "$3.5 million in sales" on Shark Tank) is read as yearly revenue; code cannot tell.
- Data sites glue words: Heart & Soil's growjo quotes were rejected because the model wrote "26 Employees" where the page has "26Employees", and the page writes "Heart and Soil", so the 800-character rule finds no "Heart & Soil" nearby. Fixing either changes how quotes are verified: Asma's decision.
- A company's own subdomain counts as someone else's page: "$13M+" from careers.formulationfactory.com is labeled an estimate.
- Hiring searches still find almost nothing (0 and 0 in this run).
- Little Spoon, now Not a fit, still has its sent demo email and an open conversation from Part B. Nothing was changed.
- Re-judging is not fully repeatable: Noob went from 25 to 10 with no size change (Not a fit both times).
- One `llm_calls` row could not be saved during the run; the warning is cut at 200 characters, before the database's reason.
- The Vitest "0 tests run" flake happened once more, right after typecheck and lint in one command; two reruns passed (499 tests).

### Phase 2d: namesakes, ranges, a clearer "fit" and more companies (Sun 6 Dec 2026, until 19:45, Africa/Algiers)

Asked by Asma after reading the Phase 2c report: fix the Cranel namesake and check every outside fact for the same problem, show size ranges as the source writes them, make quote matching tolerant of two known layout quirks, close Little Spoon's conversation, define "fit" clearly, and find more companies. Still 100% free. This phase closes the Phase 2c known issues about namesakes, ranges, Heart & Soil's quotes and Little Spoon.

- **2d.1 Cranel (data fix, nothing deleted).** `npm run fix:phase2d` (`scripts/phase2d-fixes.ts`, safe to run twice) marks the two namesake facts unverified with the reason: "based in Columbus, Ohio" (cbinsights, #206) and "about 51 employees" (prospeo, #208). The script finds them by company, category and page address, never by a guessed id. Cranel is now Weak fit 40 with "check location" (it has no verified location), as it should be.
- **2d.2 The same-business check (new).** `same-business.ts` (pure: the question, the way the answer is read, the rule) and `same-business-check.ts` (database and model). It runs for every verified fact whose page is NOT on the company's own site (its own subdomains count as its own; the Shopify check is code looking at the store, so it is never listed). One model call per company (12 facts at most per call). The model sees the company's own site (up to two saved pages, 1,500 characters each) and, for each fact, the fact, the quote, the page title, the start of the page and the passage around the quote, all as untrusted data. It answers `yes` / `no` / `unsure` and one sentence. **Only a clear "yes" keeps a fact.** "no", "unsure" and no answer at all reject it: the fact is marked unverified with the reason ("Not used: the page is about a different business with a similar name. …") and is kept in the database. Nothing is fetched: it reads saved page text. It runs in `researchCompany` right before the company is qualified, in `recheckSize`, and for companies researched earlier (`research.same_business_checked` event with a version; `--recheck-only` runs just this and the size check). A company whose facts were removed is qualified again **without a model call** (`requalifyFromSaved`): code recomputes size, contact and Shopify, and an answer that cited a removed fact becomes "not confirmed". That can only take claims away, never add one.
- **2d.3 Size ranges are stored and shown as written.** `size_detail` gained `high` and `orMore` (optional, so old rows still read). `checkSizeFact` keeps the top of a range ("51-200") and "or more" ("$10M+", "1,000+", "10 million or more"), and `describeSize` writes "51-200 employees (estimate from growjo.com)", "$10M+ revenue (estimate)". The size decision still uses the lower end, so an estimate never makes a company look bigger than its page says. `refreshSizeFact` rewrote 18 saved size facts from their saved quotes (code only, no fetch, no model): for example Integra Beauty and iRESTORE "$10M-$25M revenue", Skylight "$300M+ revenue", American Tall "100+ employees". 15 companies were qualified again; no score or tier changed.
- **2d.4 Quote matching, normalization only.** "&" and "and" are the same word, and a space missing between words ("26Employees" for "26 Employees", "Heart and Soil" for "Heart & Soil") no longer fails the match. A quote still has to be on the page, and the 800-character "near the company's name" rule is measured in real page coordinates. A space between two digits is kept ("2 6" is not "26"). Tests cover both quirks and the cases that must still fail.
- **2d.5 Little Spoon, and the rule going forward.** Its conversation (thread 13) is closed with the reason "Closed: the company was re-qualified as Not a fit (too big) after the size check", and the same sentence is in the audit log (`thread.closed`, actor agent). It had no waiting drafts. Its 3 sent demo emails are untouched; nothing was deleted (checked in the database at the end of the phase). Going forward `withdrawOutreach` runs whenever a qualification ends as Not a fit: waiting drafts (pending review, needs a person, approved but not sent) are cancelled and open conversations are closed, each with the reason and an audit event. A conversation with a booked call is left for a person. Every run also starts with a sweep (`withdrawFromAllNotAFit`) for leads that became Not a fit earlier.
- **2d.6 "Fit" has one definition (`leads/definitions.ts`).** **Fits the profile** = Strong, Good or Weak fit with no failed gate. **Ready for outreach** = Strong or Good (only these get a first email). Today shows "Ready for outreach", "Fit the profile" and "Leads to check"; Leads shows both counts and five tabs, each with one plain sentence: Ready for outreach, Fits (lower priority), Needs a check, Not a fit, All. Scoring thresholds are unchanged (Strong 70+, Good 50+, Weak 30+).
- **2d.7 16 new discovery queries (10 funding, 6 new channel), hiring last.** Shark Tank: season 18 recaps, three sharktankblog.com recap searches (seasons 16, 17, 18), "where are they now" updates for 2025 and 2026, "who got a deal this season"; "as seen on Shark Tank" brands now on Amazon, in Target and in Walmart; Kickstarter and Indiegogo products that opened their own store, plus a crowdfunding round-up; three small founder-led US brand searches in local news. The earlier queries keep their ids, so their cached results and "done" marks still count. The 13 hiring queries are now at the end of the list: a run stops as soon as enough brands are waiting, so they may never run. 56 searches in total.
- **2d.8 Tavily credits.** `GET /usage` (key in a header; only numbers printed): **107 of 1,000 this month** (104 searches, 3 extracts; plan "Researcher"). The two re-check runs of this phase made no Tavily call (their summary shows 0 searches and 0 extracts): they read saved pages. Expected for the 40-company run: 16 new searches plus about 3 to 4 credits per company, roughly 150 to 200, far under the limit.

**Results on the 27 companies already researched (no new fetch):**
- Same-business check, all 27 companies: **90 outside facts checked, 3 rejected**, all three Pepper namesakes (a recipe app, a B2B software company, an e-commerce company: "Matt Schkolnick is founder at Pepper", "Bowie Cheung is Founder at Pepper", "Pepper is headquartered in New York City"). Pepper is Not a fit 10 now (was 25). With Cranel's two facts marked by hand, **5 namesake facts are out**. The first version also rejected one correct fact (The Chair Blanket's Shark Tank funding fact, see Mistakes); version 2 keeps it, and a second pass over all 27 companies (87 facts) rejected nothing more.
- Read-only check of the final question on the three companies that matter: Cranel's 4 own facts kept, #206 and #208 rejected; all 5 Pepper facts rejected; The Chair Blanket's 2 facts kept.
- **27 researched · 14 fit the profile (5 ready for outreach, 9 lower priority) · 13 Not a fit · 5 of the fits need a check.** The target of 30 that fit the profile is **not met yet**: it depends on the 40-company run.
- Checks: typecheck and lint clean, 550 tests in 42 files pass, production build passes, `npm run smoke` on a fresh production server checks 14 pages and all are fine (including the five Leads tabs), and the text of Today and Leads shows both counts.

**Rejected:**
- Deleting the namesake facts (they stay, unverified, with the reason, so Asma can see what was removed and why).
- Letting "unsure" keep a fact (a fact we cannot tie to the company is a possible false claim; the rules say not sure → not used).
- Fuzzy quote matching (edit distance could accept a changed number; only the two named quirks are normalized).
- A rule that the company's domain must appear on the third-party page (rejected in 2c for ButcherBox and Clare V.: the data pages do not show it).
- One model call per fact (about 3 times the calls; one call per company with an answer per fact is enough).
- Changing the thresholds so a Good fit needs a why-now signal (not asked; see the first known issue).
- Deleting Little Spoon's conversation (closed with a reason instead, so the history stays).

**Known issues:**
- **A Good fit can have no "why now" signal** (Latico Leathers 60, Freestyle Snacks 60 and Fundraiser Blankets 55 show none on the Leads page). Asma's definition says a Weak fit is "fits but has no why-now signal or no contact", while Good starts at 50 points and a company can reach 50 without one. So "ready for outreach" currently includes leads with no reason to write now. Not changed, because it changes how the score is computed. Question for Asma: should Strong and Good require a why-now signal and a named contact?
- The same-business check is a second AI opinion, not proof. It is strict on purpose (only "yes" keeps a fact), so it can hide a true fact; every hidden fact is listed with its reason. The first version made one such mistake and it was found by reading the list; the answer is not fully repeatable with free models.
- Revenue "since launch" or lifetime sales is still read as yearly revenue (Cranel's "$3.5 million in sales" on Shark Tank).
- A range that straddles the limits counts by its lower end (Integra Beauty "$10M-$25M" counts as $10M). It is now visible in the text.
- The 40-company run needs many AI calls on free models whose daily quotas are partly used today. If they run out the run stops cleanly with a message and finished companies are kept; run it again the next day.
- Older `next start` servers from earlier work are still running on ports 3001, 3100, 3200, 3300 and 3417 (not started in this phase, not touched). They serve old builds.
- The Vitest "0 tests run" flake happened once this phase (reran, passed).
