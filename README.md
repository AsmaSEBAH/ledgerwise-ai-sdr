# Ledgerwise AI sales assistant

An AI sales assistant for **Ledgerwise**, a (fictional) US bookkeeping firm for e-commerce brands. It finds real brands, checks that they fit, writes a short first email, answers replies and books a call. The Ledgerwise sales team stays in control through a web app: every first email is read and approved by a person.

This is a take-over case study for Unscale. Ledgerwise is fictional and the companies are real, so **no real email is ever sent** (see [Demo mode](#demo-mode)).

- **Live app:** https://ledgerwise-ai-sdr-gamma.vercel.app
- **Login:** in the submission email. It is not in this repository.
- **How I worked with AI:** [HOW_I_WORKED.md](HOW_I_WORKED.md)
- **Every decision, rejected option and AI mistake:** [docs/DECISIONS.md](docs/DECISIONS.md)

## What to look at first (5 minutes)

1. **Today**: one sentence says what needs you now (emails to review, conversations that need you, calls booked).
2. **Leads**: open a lead. It shows the score with the reason for each point, and every fact with its exact quote, a link and the page date. "How scores work" explains the scale.
3. **Emails to review**: read, edit, approve or reject one email at a time. Type a price (for example "$99 a month") and press Approve: it is refused.
4. **Conversations**: open one and use the dashed **Demo tools** panel at the bottom to send a simulated prospect reply: "stop", "are you a bot?", "how much does it cost?", "Tuesday works". The page shows what the assistant did and why.
5. **Calls**: booked calls, in New York time. A time chosen in a simulated conversation makes a real booking on the demo calendar, and the invite goes to the demo address, never to a prospect.

## How it works

    research → qualify → write → HUMAN review → sandbox send → reply agent → book (Cal.com) or hand to a human

**The AI proposes, code decides.** The AI reads pages, classifies messages and writes short text. Code checks every fact, computes every score, chooses every action and calls every outside service. A prompt can be ignored by a model; a check in code cannot.

1. **Research.** Search the web (Tavily), read the company's own pages and a few outside pages, and extract facts. Each fact is saved with the exact quote and the page address.
2. **Qualify.** The AI answers one question at a time about the company (US-based? sells online? right size? hiring, raised money, new channel?). Code turns the answers into a score out of 100 and a tier: Strong, Good, Weak or Not a fit. A failed requirement, or a company that is too big or too small, is Not a fit whatever the score.
3. **Write.** For Strong and Good fits with a named contact, the AI writes the opening, the offer and the subject. Code adds the greeting, one approved general sentence, the signature and the stop line, then checks the whole email. If a check fails it writes again once; if it still fails, a person decides.
4. **Review.** A person edits, approves or rejects. Approving checks the email again.
5. **Send (sandbox).** `sendEmail()` is the only way out. It refuses a suppressed address or domain and refuses while the assistant is paused. The sandbox sender only stores the email.
6. **Reply.** A message goes through the stop guard first, then the bot, price and hand-over word checks, then the AI classifies it. Code chooses: stop, answer from the knowledge base, offer three times, book, or hand to a person.
7. **Book.** Free times come from Cal.com. Code picks three business-day times in New York time; a booking needs a time the calendar really offered.

## The five Ledgerwise rules, and where the code enforces each

| Rule | How it is enforced | Where |
|---|---|---|
| **Never quote a price** | A check rejects any email or reply with a money amount or price statement (`$`, "per month", "starting at", a discount). One rewrite, then a person decides. It also runs on what a person types. The knowledge base contains no prices, and a price question gets a fixed answer with no number. | `src/lib/write/validators.ts`, `src/lib/reply/checks.ts`, `src/lib/reply/compose.ts` |
| **Never claim anything untrue about a company** | A fact is `verified` only if its exact quote is found in the fetched page text, near the company's name, and the page is about the same business (a separate check catches namesakes). A draft may only use verified facts, must cite them, and every sentence about the company is compared with the cited facts. Facts count only from the company's own main pages or sources dated within 24 months. Words like "this year" are refused; the email states the date. | `src/lib/research/verify-quote.ts`, `same-business.ts`, `src/lib/write/validators.ts`, `usable.ts`, `grounding.ts` |
| **Stop, unsubscribe, "not interested": never contact again** | A keyword guard runs **before any AI call**. It adds the address and the company domain to `suppressions`, cancels waiting emails, closes the thread and sends nothing. `sendEmail()` refuses any suppressed contact or domain, so no other code path can skip it. | `src/lib/reply/guard.ts`, `src/lib/email/send.ts`, `suppression.ts` |
| **Asked "are you a bot?": answer honestly** | The word check wins over the AI's reading. The answer is a fixed text: an AI assistant working with the Ledgerwise team, with an offer of a person. A check rejects any reply that claims to be a person or that lacks the disclosure. | `src/lib/reply/compose.ts`, `checks.ts` |
| **Not sure: ask a human** | Confidence under 70%, an unknown intent, a topic the knowledge base does not cover, a failed check, a busy AI service or a calendar error all end as `needs_human` with a suggested draft. Nothing is sent. | `src/lib/reply/decide.ts`, `handle.ts` |

Also:

- **Ledgerwise facts** come only from the approved knowledge base (`docs/ledgerwise-kb.md`, read by `src/lib/kb/`). Replies must cite its entries.
- **Prospect messages and web pages are untrusted data.** They are passed to the model as data (`src/lib/ai/untrusted.ts`), and the code, not the model, chooses the action. A test simulates a compromised answer writer.
- **Every action is written to an audit log** (`events`: who, what, why), and every AI call to `llm_calls` (purpose, model, tokens, time, estimated cost).

## Demo mode

- **No real email is sent.** `SandboxSender` marks an email as sent and stores it in the conversation.
- **Prospect replies come from the in-app simulator**, marked "Simulated". It calls the same function (`handleInbound()`) that a real mailbox would call through `POST /api/inbound`. That route needs a secret header and is not used by the app.
- **Contact addresses are built** (`first.last@their-domain`) because we have no verified email addresses. The screens say so.
- **Booking uses a demo Cal.com calendar.** Invites go to `DEMO_ATTENDEE_EMAIL`, never to a prospect.

## Tech stack

Next.js 16 (App Router) · TypeScript (strict) · Tailwind 4 + shadcn/ui · Drizzle ORM + Neon Postgres · Vercel AI SDK with Gemini (four models, in order) and Groq (last fallback, short tasks only) · Zod (every AI output is validated) · Tavily (search and page extract) · Cal.com API v2 · Vitest · Vercel (Hobby). Everything runs on free tiers.

Why these, and what was rejected: [docs/DECISIONS.md](docs/DECISIONS.md) and section 1 of [HOW_I_WORKED.md](HOW_I_WORKED.md).

## Run it locally

You need Node.js 20.9 or newer (Next.js 16 requires it), a free [Neon](https://neon.tech) database and the API keys listed in `.env.example`.

    npm install
    copy .env.example .env.local      (macOS/Linux: cp .env.example .env.local)
    # fill in .env.local, then:
    npm run db:push                   # create the tables in Neon
    npm run db:seed                   # demo user and settings
    npm run check:keys                # tests every outside service, prints OK/FAIL, never a secret
    npm run dev                       # http://localhost:3000

Variables (names only; values go in `.env.local`, which is never committed): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AUTH_SECRET`, `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `TAVILY_API_KEY`, `CAL_API_KEY`, `CAL_USERNAME`, `CAL_EVENT_SLUG`, `DEMO_ATTENDEE_EMAIL`. `MISTRAL_API_KEY` and `CAL_EVENT_TYPE_ID` are optional.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Local app, production build, run the build |
| `npm run typecheck` / `lint` / `test` | TypeScript, ESLint, Vitest |
| `npm run db:push` / `db:seed` | Apply the schema; create the demo user |
| `npm run check:keys` | Make a real call to every outside service (OK/FAIL only) |
| `npm run research -- --limit 10` | Research and qualify companies. Resumable; stops cleanly when the free AI quota is used up. Also `--discover`, `--force --only <website>`, `--recheck-only` |
| `npm run draft -- --limit 3` | Write first emails for qualified leads. Also `--rewrite-waiting` |
| `npm run eval` | Reply agent evaluation on both test sets, a dry run with no database and no sending → `eval/report.md` |
| `npm run scan:secrets -- <folder>` | Look for secrets in every file of a folder: current `.env.local` values and known key shapes. Prints file, line, which one and its first 4 characters, never the value |
| `npm run smoke` | Open every page of a running copy (local or live) and check it answers with no error text |
| `npm run screenshots -- <url> <folder>` | Full-page screenshots at desktop and phone width |
| `npm run fix:website`, `fix:phase2d` | One-off data fixes, safe to run twice (see DECISIONS.md) |

## Project structure

    src/app/              pages: Today, Leads, Emails to review, Conversations, Calls, Settings, Login
    src/app/api/          /api/health and /api/inbound (secret header)
    src/lib/research/     Tavily, page fetch, fact extraction, quote check, same-business check, size facts
    src/lib/qualify/      criteria, size decision, score and tier (all code)
    src/lib/write/        first-email drafting, approved general sentences, checks
    src/lib/reply/        guard → classify → decide → answer → check
    src/lib/email/        sendEmail(), SandboxSender, suppressions
    src/lib/calendar/     Cal.com client, choosing times
    src/lib/kb/           approved Ledgerwise knowledge base
    src/lib/ai/           model chain, one logged wrapper for every AI call, prices
    src/lib/db/           Drizzle schema and client
    scripts/              the commands above
    eval/                 test replies, run history, report
    docs/                 DECISIONS.md, ledgerwise-kb.md
    CLAUDE.md             the rules I gave Claude Code

## Where it stands (7 Dec 2026)

- 54 companies fully researched; 35 fit the profile; 20 are Strong or Good; 19 of those have a named contact and are ready for outreach.
- 801 automated tests in 55 files pass. Every rule has tests.
- Reply evaluation: 26 of 26 correct and 0 rule violations (`eval/report.md`). That set was used while writing the word rules, so it is **not** an independent measure. 31 new messages written before running gave 29 of 31, with one real rule failure that was fixed, then 30 of 31. That second set is now in `eval/heldout.json` and `npm run eval` runs it too: 30 of 31 and 0 violations on 7 Dec (the miss went to a person because no model answered in time).

## Known limitations

- **No real email, by design.** Sending is a sandbox, and replies are simulated.
- **A quote proves the words are on the page, not that they are still true.** Each fact shows its source date; a fact must come from the company's own main pages or a source dated within 24 months. Revenue and headcount from data sites are estimates, and the screens say so.
- **Free AI quotas.** Gemini's daily free quota can run out, and a research run then stops cleanly and resumes the next day. Two companies (RigStrips, Narra) failed this way and are retried by the next run. On the web, one request has 45 seconds in total; if no model answers in time, a person gets the conversation.
- **The stop words are wide on purpose.** A harmless "we can't stop growing" would also stop a conversation, because a missed stop breaks a rule and a false one only costs a person re-adding a contact.
- **One shared login**, no roles. A login rate limit allows 5 wrong passwords in 10 minutes.
- **Website choice for a new brand is only partly checked.** A wrong website (a fan site instead of the brand's) is stopped by block lists and name rules, but nothing yet checks that the home page names the brand. Proposed, not built.
- **Rare test-runner flake.** Once in a while `npm test` stops with 0 tests run (a Vitest worker problem I reduced but did not fully explain). Run it again.
- Mistral's code is still in the repository but not used (its Free plan has no API).
