import { z } from "zod";
import { handleInbound } from "@/lib/reply/handle";
import { INBOUND_HEADER, isValidInboundSecret } from "@/lib/reply/inbound-secret";

// Where a mailbox integration would deliver a prospect's reply: the same function the in-app
// simulator calls, but for a real message (not marked "Simulated"). No email is ever sent from here.
//
//   POST /api/inbound   header x-inbound-secret: <derived from AUTH_SECRET>   body {"threadId": 12, "text": "..."}
//
// Public in the proxy (no session cookie), so this route is its own gatekeeper.
export const maxDuration = 60;

const bodySchema = z.object({ threadId: z.number().int().positive(), text: z.string().trim().min(1).max(5000) });

export async function POST(request: Request) {
  if (!isValidInboundSecret(request.headers.get(INBOUND_HEADER), process.env.AUTH_SECRET)) {
    return Response.json({ error: "Not allowed." }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Send JSON like {"threadId": 1, "text": "..."}.' }, { status: 400 });

  try {
    const result = await handleInbound(parsed.data.threadId, parsed.data.text, { simulated: false });
    return Response.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === "This conversation does not exist.") {
      return Response.json({ error: "No such conversation." }, { status: 404 });
    }
    console.error("Inbound message failed:", error instanceof Error ? error.message : error);
    return Response.json({ error: "The message was saved but could not be processed." }, { status: 500 });
  }
}
