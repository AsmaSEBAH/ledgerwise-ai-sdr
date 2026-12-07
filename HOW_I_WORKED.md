# How I worked

I planned and reviewed; Claude Code wrote nearly all the code. Numbers come from the database (`llm_calls`, `evidence`, `tavily_cache`), `eval/report.md` and `docs/DECISIONS.md`, as of 7 Dec 2026.

## 1. Tools, and why

- **Claude in a claude.ai chat** was my tech lead: it analysed the brief, checked free tiers live, wrote CLAUDE.md, `.claude/settings.json` and one prompt per phase with acceptance criteria, and reviewed every phase result I pasted back. The chat is in my session exports.
- **Claude Code in VS Code** wrote the code, on `opusplan` (Opus plans, Sonnet writes) so my plan limit lasted.
- **One TypeScript app** (Next.js, Tailwind/shadcn, Drizzle, Neon Postgres, Vercel Hobby). Dropped: a Python backend (two deploys), Supabase (pauses free projects after 7 days of low use), Render free (sleeps).
- **AI models** through the Vercel AI SDK. Mistral was the plan, but its Free plan has no API. Now four Gemini Flash models in turn, then Groq for short tasks only (about 8,000 tokens a minute free). Dropped: Cerebras (free tier ended July 2026). I declined about $2 of Mistral pay-as-you-go to stay 100% free.
- **Tavily** for search and page reading (1,000 free credits a month); Exa and Firecrawl considered. Company sites are fetched directly first, which is free.
- **Cal.com API v2** for booking. Dropped: Google Calendar directly (OAuth apps in testing mode get refresh tokens that expire after 7 days).
- **Vitest** for tests, **playwright-core** for screenshots, no extra MCP servers, **Loom** for the video (free plan stops at 5 minutes).

## 2. My plan, and how it changed

Six phases, thin end to end first: foundation, research and qualify, write and review, reply and book, evaluation, polish.

I misread the deadline: I thought 4 days, the brief says 72 hours, so Sun 6 Dec 16:09. I started planning Sunday 01:43, so the plan shrank to about 14 hours. At 14:05 on Sunday, before the deadline, I emailed Unscale to say so and asked to send by Mon 7 Dec 23:59 CET, because I prefer complete, tested work to rushed work. I do not count the later work as on time: 6 commits are before 16:09 Sunday, the rest after (`git log` shows the times).

What changed:
- Mistral out, Gemini plus Groq in. Free quotas, not design, set the pace of research.
- "Qualified" no longer needs both gates confirmed: with strict gates 0 of 12 leads qualified. A person approves every first email, and a failed gate is still Not a fit.
- Size became a gate (too big, then too small) after I saw results.
- The AI writes only the opening, the offer and the subject of an email; code writes the rest.

## 3. Rules and context I gave Claude Code

- **CLAUDE.md**, read at the start of every session: client, ideal customer, the five Ledgerwise rules ("enforce in code, with tests"), architecture, UX rules, secrets, definition of done. Then `docs/DECISIONS.md`.
- **`.claude/settings.json`**: reading `.env` files is denied; only a short list of npm, drizzle, shadcn and git commands runs without asking.
- **One prompt per phase** with acceptance criteria. Every task starts in plan mode, and Claude Code must ask before big or hard-to-undo choices (a paid service, a schema change, a change in how a rule is enforced; see mistake 7). It reads the docs of the installed versions before using an API.
- **A decisions log**: each phase records decisions, rejected options and mistakes with how they were caught.

## 4. Where the AI got it wrong, and how it was caught

1. **A free Mistral API that does not exist.** The plan trusted an outdated help article. The first live call returned 402 on all 13 models while `check:keys` passed, because it only listed models. It now makes a real chat call.
2. **True quotes about the wrong company.** "Curie" matched a Shopify app, and every quote really was on its page. Found by reading every evidence row, not the counts. A same-business check now catches namesakes (Pepper). Its first version wrongly removed a correct fact, found by reading each removal's reason.
3. **Too big, too small.** ButcherBox scored Good fit. Unknown size only meant fewer points, so nothing could reject a big company. I caught it reviewing the run table. Size is now decided by code. Liquid Youth, which I also caught: 7 people but about $342K revenue, so too small.
4. **Deviled Egg Co. got a Shark Tank fan site as its website,** and its true facts were thrown out. I saw it reading the lead. Block lists and a name rule fix it. Still open: nothing checks that a home page names the brand.
5. **The first three drafts said more than their facts.** "Hi there" to "Dr. Lance Li"; "multi-channel expansion" for a Shopify store; "Target nationwide" from an undated blog title. I found it by reading them; the checks had looked only at the whole email. Each sentence is now compared with the facts it cites. A later fix copied a prompt example into 11 of 13 drafts; Claude Code found that itself.
6. **Relative dates.** "By the end of this year" in Little Spoon's email came from a page of unknown year. I caught it in review. Time words are refused; facts must come from the company's own pages or be dated within 24 months; a month read from a page address counts as a month only.
7. **The AI-written general sentence failed 0 of 11 drafts.** Claude Code stopped and asked before changing how a rule is enforced. Code now picks one of 4 approved sentences for each situation.
8. **A first evaluation score of 26 of 26.** Its word lists were written while reading those same messages. Thirty-one new messages, written before any run, scored 29: one real failure ("please don't follow up" got a polite reply). The guard was widened; 30 of 31.
9. **Fine locally, 504 on Vercel.** Two free models sometimes never answer, and Vercel stops a function at 60 seconds. Found only on the live URL. Now a request has 45 seconds, then goes to a person.
10. **A stale server, three times.** An old process held the port and served an old build. Once a smoke test passed against it; once Claude Code rewrote working code to fix a "hang". Now it checks the port, not just the task.
11. **Two Claude Code sessions at once.** One commit swept in the other's files. Now only named files are staged, and the list is read before each commit.
12. **Mine.** In a live test I typed a prospect's message into the human reply box, which took over the thread. The rule worked, but the two boxes looked alike, so I redesigned them. A demo password reached a session log through an editor selection, and a session token showed in command output. I rotated both (new password, new `AUTH_SECRET`) instead of editing logs, which must stay unedited.

## 5. How I checked the answers

- **Tests:** 801 in 55 files, including 25 ways of asking to stop, every rule, and a compromised answer writer.
- **Reply evaluation** (`npm run eval`, a dry run): 26 of 26, 0 rule violations. Not independent (mistake 8). Held-out 31: 29, then 30, 0 violations; the last miss was an Etsy question the agent answered truthfully from the knowledge base. The set is now `eval/heldout.json` and runs with `npm run eval`: on 7 Dec, 30 of 31, 0 violations; the miss ("Is a human reading this?") went to a person because no model answered in time.
- **Quote verification:** 385 facts saved, 326 verified, 59 not used: 9 with the quote not on the page or not near the company's name, 7 (4 companies) about a different business with the same name, the rest contact names or roles missing from the quote, quotes too short, or size numbers not in the quote.
- **Same business:** 90 outside facts on 27 companies, 3 rejected, plus 2 Cranel facts I marked by hand. A second pass over 87 facts rejected nothing more.
- **Size:** code checks every number in its quote. Of 55 scored companies: 4 Strong, 16 Good, 15 Weak, 20 Not a fit.
- **Live tests:** the reply flow on the live URL (where mistake 9 showed) and one real booking, cancelled at once. I read the first drafts myself.
- **Manual spot-check of 10 companies, done by me today:** [MANUAL SPOT-CHECK: to fill]

## 6. What it costs, and what next

From `llm_calls` (625 calls, 6 to 7 Dec): **$0.99 at paid list prices**. The 118 failed calls (87 quota, 13 busy, 12 timeouts, 6 Mistral 402) cost nothing. Hosting and every service ran on free tiers: I paid **$0**.

- **Per researched company:** about **$0.016** (find, read, check, score; includes reruns) and about 3.5 Tavily credits (about 189 of 1,000 used: 183 searches, 32 pages read). I did not check Tavily's paid price, so no Tavily dollars.
- **Per first-email draft:** about **$0.002** ($0.118 for 56 drafts, with retries and redrafts).
- **Per reply:** about **$0.001**. A stop costs nothing, since no model runs.
- Gemini 3.8 and 3.6 Flash double in price on 1 Jan 2027: the same work would be about $1.23. For 1,000 companies, arithmetic gives about $16 plus 3,500 Tavily credits (not run).

Next: check that a home page names the brand before accepting a website; verified email addresses and a real sending domain with an unsubscribe link before any real email; a larger independent test set with real replies; facts refreshed on a schedule; one login per person.
