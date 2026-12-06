import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { CirclePause, CirclePlay } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { settings } from "@/lib/db/schema";
import { setPausedAction } from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireSession();
  const [row] = await getDb().select({ paused: settings.agentPaused }).from(settings).where(eq(settings.id, 1)).limit(1);
  const paused = row?.paused ?? false;

  return (
    <>
      <PageHeader title="Settings" description="Control how the assistant works for your team." />

      <Card className="max-w-2xl">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>The assistant</CardTitle>
            {paused ? (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                Paused
              </Badge>
            ) : (
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">
                Working
              </Badge>
            )}
          </div>
          <CardDescription>
            {paused
              ? "The assistant is paused. It sends nothing, and every new reply from a prospect waits for you under Conversations."
              : "The assistant answers prospects' replies that it can answer safely, and hands everything else to you. Pause it to stop all sending right away."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {paused ? (
            <form action={setPausedAction.bind(null, false, "/settings")}>
              <SubmitButton pendingText="Working…">
                <CirclePlay aria-hidden />
                Resume the assistant
              </SubmitButton>
            </form>
          ) : (
            <form action={setPausedAction.bind(null, true, "/settings")}>
              <SubmitButton variant="outline" pendingText="Working…">
                <CirclePause aria-hidden />
                Pause the assistant
              </SubmitButton>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
