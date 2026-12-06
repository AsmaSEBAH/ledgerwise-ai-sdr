import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, FlaskConical, Hand, Send, UserRound } from "lucide-react";
import { FlashNote } from "@/components/flash-note";
import { StateBadge } from "@/components/conversations/state-badge";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { formatCallTime, formatNewYork } from "@/lib/format";
import { readFlash } from "@/lib/flash";
import { ACTOR_LABELS, SIMULATOR_PRESETS } from "@/lib/reply/present";
import { getConversation, type ThreadMessage } from "@/lib/reply/queries";
import { cn } from "@/lib/utils";
import { handBackAction, sendReplyAction, simulateReplyAction, takeOverAction } from "./actions";

export const metadata: Metadata = { title: "Conversation" };

// Simulating a reply calls the AI and the calendar, which can take a while.
export const maxDuration = 60;

const AUTHOR_LABELS: Record<Exclude<ThreadMessage["author"], "prospect">, string> = {
  first_email: "First email, approved by you",
  assistant: "Assistant",
  person: "You (Sam)",
};

export default async function ConversationPage(props: PageProps<"/conversations/[id]">) {
  const { id } = await props.params;
  const threadId = Number(id);
  if (!Number.isInteger(threadId) || threadId < 1) notFound();
  const conversation = await getConversation(threadId);
  if (!conversation) notFound();

  const flash = await readFlash("conversation");
  const ownFlash = flash?.ref === threadId ? flash : null;
  const { state } = conversation;

  return (
    <>
      <Link href="/conversations" className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden />
        All conversations
      </Link>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Link href={`/leads/${conversation.company.id}`} className="underline-offset-4 hover:text-primary hover:underline">
              {conversation.company.name}
            </Link>
          </h1>
          <StateBadge state={state} />
        </div>
        <p className="text-sm text-muted-foreground">
          With {conversation.contact.name}
          {conversation.contact.title ? `, ${conversation.contact.title}` : ""} · {conversation.subject}
        </p>
      </div>

      <div role="note" className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
        <FlaskConical className="size-5 shrink-0" aria-hidden />
        <p>
          <span className="font-medium">Demo mode:</span> emails are stored, never delivered. Prospect replies come from the “Demo tools” panel at the bottom of this page.
        </p>
      </div>

      <FlashNote flash={ownFlash} />

      {state.key === "needs_you" && conversation.statusReason ? (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="space-y-1 text-sm">
            <p className="font-medium">This conversation needs you</p>
            <p>{conversation.statusReason}</p>
          </div>
        </div>
      ) : state.key === "stopped" && conversation.statusReason ? (
        <div role="note" className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950">
          <Hand className="mt-0.5 size-5 shrink-0" aria-hidden />
          <p>{conversation.statusReason}</p>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section aria-label="Messages" className="space-y-3">
            {conversation.messages.length === 0 ? (
              <p className="text-sm text-muted-foreground">No messages yet.</p>
            ) : (
              conversation.messages.map((message) => (
                <article key={message.id} className={cn("rounded-xl border p-4", message.direction === "inbound" ? "bg-card" : "bg-accent/40")}>
                  <header className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      {message.author === "prospect" ? conversation.contact.name : AUTHOR_LABELS[message.author]}
                      {message.simulated ? (
                        <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-900">
                          Simulated
                        </Badge>
                      ) : null}
                    </span>
                    <time dateTime={message.createdAt.toISOString()}>{formatNewYork(message.createdAt)}</time>
                  </header>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.body}</p>
                </article>
              ))
            )}
          </section>

          <Card className="border-primary/40">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle className="text-base">You (Sam)</CardTitle>
                <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
                  Email to the prospect
                </Badge>
              </div>
              <CardDescription>
                {conversation.suggestion
                  ? "The assistant suggested the reply below. Read it, change it, then send. Nothing goes out until you press the button."
                  : "Write your own reply. It goes to the prospect as an email from Sam, and you take over: the assistant stays silent until you hand the conversation back."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {conversation.stopped ? (
                <p className="text-sm text-muted-foreground">This person asked us to stop, so no reply can be sent.</p>
              ) : (
                <form action={sendReplyAction.bind(null, threadId)} className="space-y-3">
                  <Textarea name="body" defaultValue={conversation.suggestion?.body ?? ""} rows={8} aria-label="Your reply, written as Sam" className="text-sm leading-relaxed" required />
                  <SubmitButton pendingText="Sending…">
                    <Send aria-hidden />
                    Send as Sam
                  </SubmitButton>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Who is answering</CardTitle>
              <CardDescription>{conversation.mode === "human" ? "You have this conversation. The assistant stays silent." : "The assistant answers replies and hands anything unclear to you."}</CardDescription>
            </CardHeader>
            <CardContent>
              {conversation.stopped ? null : conversation.mode === "human" ? (
                <form action={handBackAction.bind(null, threadId)}>
                  <SubmitButton variant="outline" pendingText="Working…">
                    Hand back to the assistant
                  </SubmitButton>
                </form>
              ) : (
                <form action={takeOverAction.bind(null, threadId)}>
                  <SubmitButton variant="outline" pendingText="Working…">
                    <UserRound aria-hidden />
                    Take over
                  </SubmitButton>
                </form>
              )}
            </CardContent>
          </Card>

          {conversation.offeredSlots.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Times offered</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {conversation.offeredSlots.map((slot) => (
                    <li key={slot}>{formatCallTime(new Date(slot))}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">What happened</CardTitle>
              <CardDescription>Every step, and why.</CardDescription>
            </CardHeader>
            <CardContent>
              {conversation.log.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing yet.</p>
              ) : (
                <ol className="space-y-3">
                  {conversation.log.map((entry) => (
                    <li key={entry.id} className="space-y-0.5 text-sm">
                      <p className="text-xs text-muted-foreground">
                        {ACTOR_LABELS[entry.actor]} · {formatNewYork(entry.createdAt)}
                      </p>
                      <p>{entry.reason}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* Clearly apart from the box above: it plays the PROSPECT, and nothing here is a real email. */}
      <section aria-labelledby="demo-tools-title" className="space-y-4 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50/60 p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <FlaskConical className="size-5 text-sky-900" aria-hidden />
            <h2 id="demo-tools-title" className="text-base font-semibold">
              Demo tools
            </h2>
            <Badge variant="outline" className="border-sky-300 bg-white text-sky-900">
              Demo only
            </Badge>
          </div>
          <p className="max-w-3xl text-sm text-sky-950">
            Pretend to be the prospect, to see how the assistant reacts. Nothing here is a real email and nothing is sent to anyone. The message is
            handled exactly like a real reply, and it is marked “Simulated”. To write to the prospect yourself, use the “You (Sam)” box above.
          </p>
        </div>
        <form action={simulateReplyAction.bind(null, threadId)} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {SIMULATOR_PRESETS.map((preset) => (
              <SubmitButton key={preset.key} name="preset" value={preset.key} variant="outline" size="sm" formNoValidate pendingText="Working…">
                {preset.label}
              </SubmitButton>
            ))}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="simulated-text" className="text-sm font-medium">
              Prospect (simulated)
            </label>
            <Textarea id="simulated-text" name="text" rows={3} placeholder="Or write what the prospect says…" className="bg-white text-sm" />
          </div>
          <SubmitButton variant="outline" pendingText="The assistant is reading it… (about 10 seconds)">
            Send as the prospect (simulated)
          </SubmitButton>
        </form>
      </section>
    </>
  );
}
