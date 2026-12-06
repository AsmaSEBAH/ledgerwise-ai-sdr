import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Conventions
// - IDs are small integers. Drafts cite evidence by ID, and an LLM copies "12" far
//   more reliably than a 36-character UUID.
// - Times are "timestamp with time zone" (stored in UTC). The UI shows New York time.
// - Status columns are text with a TypeScript list of allowed values (not Postgres
//   enum types), so adding a status later is a code change, not a migration.
// - Deleting a company deletes its research, contacts and emails. Log tables
//   (events, llm_calls) keep their rows and only lose the link.

const id = () => integer("id").primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------- Allowed values ----------

// "skipped": the website we found belongs to a different business with the same name; nothing is kept.
export const RESEARCH_STATUSES = ["pending", "done", "failed", "skipped"] as const;
// Strong fit >= 70, Good fit 50-69, Weak fit 30-49, Not a fit < 30 or a failed gate.
export const QUALIFICATION_TIERS = ["strong", "good", "weak", "not_a_fit"] as const;
export const EVIDENCE_CATEGORIES = [
  "location",
  "products",
  "sales_channels",
  "size",
  "funding",
  "hiring",
  "expansion",
  "contact",
  "platform", // written only by the code-run Shopify check, never by the LLM
] as const;
export const SIGNAL_TYPES = ["hiring", "funding", "new_channel"] as const;
export const CANDIDATE_STATUSES = ["new", "done", "skipped", "failed"] as const;
export const FETCH_METHODS = ["tavily_extract", "tavily_search", "direct"] as const;
export const TAVILY_ENDPOINTS = ["search", "extract"] as const;
export const EMAIL_KINDS = ["first_email", "reply"] as const;
// needs_human: the assistant could not write a draft that passes the checks; a person fixes or rejects it.
export const EMAIL_STATUSES = ["pending_review", "needs_human", "approved", "rejected", "sent", "cancelled"] as const;
export const THREAD_MODES = ["agent", "human"] as const;
// stopped: the contact asked us to stop; nothing is ever sent to them again.
export const THREAD_STATUSES = ["open", "needs_human", "booked", "stopped", "closed"] as const;
export const MESSAGE_DIRECTIONS = ["inbound", "outbound"] as const;
export const BOOKING_STATUSES = ["confirmed", "cancelled"] as const;
export const SUPPRESSION_KINDS = ["email", "domain"] as const;
export const EVENT_ACTORS = ["agent", "human", "system"] as const;

// ---------- Shapes stored as JSON ----------

/** One qualification criterion: the LLM's judgment, the evidence behind it, and the points code gave it. */
export type CriterionJudgment = {
  criterion: string;
  verdict: "yes" | "no" | "unknown";
  reason: string;
  evidenceIds: number[];
  points: number;
};

/**
 * What a "size" fact says, in a form code can compare with the limits (src/lib/qualify/size.ts).
 * Written only by the size check, after code has found the number in the verified quote.
 *   employees / revenue: `value` is the number of people, or yearly revenue in US dollars (for a
 *   range, the lower end); public_company / owned_by_large_group: `value` is null.
 *   estimate: the number comes from a page the company did not write (a data site, an article).
 *   high / orMore (Phase 2d, optional so older rows stay valid): the rest of what the source wrote.
 *   "51-200 employees" → value 51, high 200. "$10M+" → value 10000000, orMore true. The size
 *   decision still uses `value` (the lower end); the app shows the range as the source wrote it.
 */
export const SIZE_KINDS = ["employees", "revenue", "public_company", "owned_by_large_group"] as const;
export type SizeDetail = {
  kind: (typeof SIZE_KINDS)[number];
  value: number | null;
  estimate: boolean;
  high?: number | null;
  orMore?: boolean;
};

/** The result of one automatic check on an email draft (for example "no prices"). */
export type CheckResult = {
  check: string;
  passed: boolean;
  detail?: string;
};

// ---------- Team and settings ----------

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(), // stored in lowercase
  passwordHash: text("password_hash").notNull(),
  name: text("name"),
  createdAt: createdAt(),
});

export const settings = pgTable(
  "settings",
  {
    // Always exactly one row, with id = 1.
    id: integer("id").primaryKey().default(1),
    agentPaused: boolean("agent_paused").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (table) => [check("settings_single_row", sql`${table.id} = 1`)],
);

// ---------- Research and qualification ----------

export const companies = pgTable("companies", {
  id: id(),
  name: text("name").notNull(),
  domain: text("domain").notNull().unique(), // lowercase, without "www."
  websiteUrl: text("website_url"),
  researchStatus: text("research_status", { enum: RESEARCH_STATUSES }).notNull().default("pending"),
  researchError: text("research_error"),
  researchedAt: timestamp("researched_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A fact about a company is only usable with its exact quote and the page it came from. */
export const evidence = pgTable(
  "evidence",
  {
    id: id(),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    category: text("category", { enum: EVIDENCE_CATEGORIES }).notNull(),
    fact: text("fact").notNull(),
    quote: text("quote").notNull(), // exact words from the page
    sourceUrl: text("source_url").notNull(),
    sourceTitle: text("source_title"),
    // true only if the quote was found in the fetched page text
    verified: boolean("verified").notNull().default(false),
    // Why a quote was rejected (null when verified). Rejected rows are kept for the audit trail
    // and for the research summary, but no screen and no qualification step ever reads them.
    rejectionReason: text("rejection_reason"),
    // Only on "size" facts: the number code checked in the quote (null for every other fact).
    sizeDetail: jsonb("size_detail").$type<SizeDetail>(),
    createdAt: createdAt(),
  },
  (table) => [index("evidence_company_id_idx").on(table.companyId)],
);

export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title"),
    email: text("email"),
    linkedinUrl: text("linkedin_url"),
    sourceUrl: text("source_url"), // where we found this person
    // The verified quote that proves this person's name and role (shown on the contact card).
    evidenceId: integer("evidence_id").references(() => evidence.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("contacts_company_id_idx").on(table.companyId)],
);

/** Latest qualification of a company. The score and tier are computed by code, not by the LLM. */
export const qualifications = pgTable("qualifications", {
  id: id(),
  companyId: integer("company_id")
    .notNull()
    .unique()
    .references(() => companies.id, { onDelete: "cascade" }),
  score: integer("score").notNull(),
  tier: text("tier", { enum: QUALIFICATION_TIERS }).notNull(),
  // true when a gate (US-based, sells online) could not be confirmed: a person should check.
  needsReview: boolean("needs_review").notNull().default(false),
  criteria: jsonb("criteria").$type<CriterionJudgment[]>().notNull(),
  summary: text("summary").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Brands found by discovery, before we know their website. Kept apart from `companies`
 * because a job post often has no website, and companies.domain is required and unique.
 */
export const candidates = pgTable(
  "candidates",
  {
    id: id(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(), // lowercase letters and digits only, for deduplication
    domain: text("domain"), // known only when the search result or the brand's site gave it
    signal: text("signal", { enum: SIGNAL_TYPES }).notNull(),
    sourceUrl: text("source_url").notNull(), // the job post or article that mentioned the brand
    sourceTitle: text("source_title"),
    sourcePublishedAt: timestamp("source_published_at", { withTimezone: true }),
    status: text("status", { enum: CANDIDATE_STATUSES }).notNull().default("new"),
    skipReason: text("skip_reason"), // plain English, e.g. "marketplace"
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("candidates_name_key_idx").on(table.nameKey)],
);

/** The text of every page we read. Quotes are verified against this text, and only this text. */
export const sourcePages = pgTable("source_pages", {
  id: id(),
  url: text("url").notNull().unique(),
  title: text("title"),
  text: text("text").notNull(),
  fetchMethod: text("fetch_method", { enum: FETCH_METHODS }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every Tavily answer, so a rerun never spends credits twice for the same query or URL. */
export const tavilyCache = pgTable(
  "tavily_cache",
  {
    id: id(),
    endpoint: text("endpoint", { enum: TAVILY_ENDPOINTS }).notNull(),
    cacheKey: text("cache_key").notNull(), // the query plus its options, or the page URL
    response: jsonb("response").$type<unknown>().notNull(),
    credits: integer("credits").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("tavily_cache_key_idx").on(table.endpoint, table.cacheKey)],
);

// ---------- Conversations ----------

/** One email conversation with one contact. */
export const threads = pgTable(
  "threads",
  {
    id: id(),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    // agent = the assistant may answer; human = a person has taken over
    mode: text("mode", { enum: THREAD_MODES }).notNull().default("agent"),
    status: text("status", { enum: THREAD_STATUSES }).notNull().default("open"),
    statusReason: text("status_reason"), // plain-English why, shown in the UI
    // The call times offered to the prospect (ISO, UTC), in the order offered, so "the second one" can be booked
    offeredSlots: jsonb("offered_slots").$type<string[]>().notNull().default([]),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("threads_status_idx").on(table.status),
    index("threads_contact_id_idx").on(table.contactId),
  ],
);

/** Every outbound email, from draft to sent: first emails and replies. */
export const emails = pgTable(
  "emails",
  {
    id: id(),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    threadId: integer("thread_id").references(() => threads.id, { onDelete: "set null" }),
    kind: text("kind", { enum: EMAIL_KINDS }).notNull(),
    status: text("status", { enum: EMAIL_STATUSES }).notNull().default("pending_review"),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    evidenceIds: integer("evidence_ids").array().notNull().default([]),
    checks: jsonb("checks").$type<CheckResult[]>().notNull().default([]),
    reviewedByUserId: integer("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("emails_status_idx").on(table.status),
    index("emails_contact_id_idx").on(table.contactId),
    index("emails_thread_id_idx").on(table.threadId),
  ],
);

/** What was actually exchanged in a thread, in both directions. */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    threadId: integer("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: MESSAGE_DIRECTIONS }).notNull(),
    // true when the reply came from the in-app simulator, not from a real mailbox
    simulated: boolean("simulated").notNull().default(false),
    fromEmail: text("from_email").notNull(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    emailId: integer("email_id").references(() => emails.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("messages_thread_id_idx").on(table.threadId)],
);

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    threadId: integer("thread_id").references(() => threads.id, { onDelete: "set null" }),
    calBookingUid: text("cal_booking_uid").notNull().unique(),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    // Always DEMO_ATTENDEE_EMAIL, never the prospect's real address.
    attendeeEmail: text("attendee_email").notNull(),
    status: text("status", { enum: BOOKING_STATUSES }).notNull().default("confirmed"),
    meetingUrl: text("meeting_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("bookings_contact_id_idx").on(table.contactId)],
);

/** "Never contact again" list. sendEmail() refuses any email address or domain listed here. */
export const suppressions = pgTable(
  "suppressions",
  {
    id: id(),
    kind: text("kind", { enum: SUPPRESSION_KINDS }).notNull(),
    value: text("value").notNull(), // lowercase email address or domain
    reason: text("reason").notNull(),
    sourceMessageId: integer("source_message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("suppressions_kind_value_idx").on(table.kind, table.value)],
);

// ---------- Logs ----------

/** Audit log: who did what, and why. */
export const events = pgTable(
  "events",
  {
    id: id(),
    actor: text("actor", { enum: EVENT_ACTORS }).notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(), // e.g. "email.approved", "thread.handed_to_human"
    reason: text("reason").notNull(), // plain-English why
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    threadId: integer("thread_id").references(() => threads.id, { onDelete: "set null" }),
    emailId: integer("email_id").references(() => emails.id, { onDelete: "set null" }),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (table) => [
    index("events_created_at_idx").on(table.createdAt),
    index("events_company_id_idx").on(table.companyId),
    index("events_thread_id_idx").on(table.threadId),
  ],
);

/** One row per LLM call: what it was for, which model, tokens, time and estimated cost. */
export const llmCalls = pgTable(
  "llm_calls",
  {
    id: id(),
    purpose: text("purpose").notNull(), // e.g. "extract_evidence", "classify_reply"
    provider: text("provider").notNull(), // "mistral" or "google"
    model: text("model").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    latencyMs: integer("latency_ms").notNull(),
    estimatedCostUsd: doublePrecision("estimated_cost_usd"),
    ok: boolean("ok").notNull(),
    error: text("error"),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    threadId: integer("thread_id").references(() => threads.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("llm_calls_created_at_idx").on(table.createdAt)],
);
