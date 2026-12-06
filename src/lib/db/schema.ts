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

export const RESEARCH_STATUSES = ["pending", "done", "failed"] as const;
export const QUALIFICATION_TIERS = ["A", "B", "C", "not_a_fit"] as const;
export const EMAIL_KINDS = ["first_email", "reply"] as const;
export const EMAIL_STATUSES = ["pending_review", "approved", "rejected", "sent", "cancelled"] as const;
export const THREAD_MODES = ["agent", "human"] as const;
export const THREAD_STATUSES = ["open", "needs_human", "booked", "closed"] as const;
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
    category: text("category").notNull(), // e.g. platform, hiring, funding (defined in phase 2)
    fact: text("fact").notNull(),
    quote: text("quote").notNull(), // exact words from the page
    sourceUrl: text("source_url").notNull(),
    sourceTitle: text("source_title"),
    // true only if the quote was found in the fetched page text
    verified: boolean("verified").notNull().default(false),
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
  criteria: jsonb("criteria").$type<CriterionJudgment[]>().notNull(),
  summary: text("summary").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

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
