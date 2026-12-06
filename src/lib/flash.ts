import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";

// A "flash" is the short message shown once after a button press ("Saved.", "Not sent. ..."). Every
// action ends with a redirect, and the message travels in a cookie that lives for 30 seconds.
//   - Why a redirect instead of returning the message from the action? One pattern for every button,
//     it works with and without JavaScript, and the page that loads next shows fresh data.
//   - Why not a query string? A link such as /review?note=... could put any text on a signed-in
//     user's screen. A cookie can only be set by our own server.

const FLASH_COOKIE = "lw_flash";
const flashSchema = z.object({
  /** The page that shows it, so a message never appears on another page. */
  scope: z.string(),
  /** What it is about (an email or a conversation), so only that card shows it. */
  ref: z.number().int().nullable(),
  ok: z.boolean(),
  message: z.string().max(600),
});

export type Flash = z.infer<typeof flashSchema>;

export async function setFlash(flash: Omit<Flash, "ref"> & { ref?: number | null }): Promise<void> {
  const store = await cookies();
  store.set(FLASH_COOKIE, JSON.stringify({ ...flash, ref: flash.ref ?? null }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30,
  });
}

/** The message for this page, if there is one. It disappears by itself after 30 seconds. */
export async function readFlash(scope: string): Promise<Flash | null> {
  const raw = (await cookies()).get(FLASH_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = flashSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.scope === scope ? parsed.data : null;
  } catch {
    return null;
  }
}
