"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { recentLoginFailures, recordLoginFailure } from "./login-attempts";
import { clientIp, hashIp, loginLimit, waitMessage, wrongPasswordMessage } from "./login-limit";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "./password";
import { LOGIN_PATH } from "./routes";
import { createSession, deleteSession } from "./session";

export type LoginState = {
  error?: string;
  email?: string; // sent back so the form keeps what was typed
};

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
});

export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const parsed = loginSchema.safeParse({ email, password: formData.get("password") ?? "" });
  if (!parsed.success) {
    return { error: "Please enter your email address and your password.", email };
  }

  try {
    // The limit is checked BEFORE the password, so a visitor who has to wait cannot keep guessing,
    // and nobody can tell from the answer whether a guess was close.
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("AUTH_SECRET is not set");
    const ipHash = hashIp(clientIp(await headers()), secret);
    const before = loginLimit(await recentLoginFailures(ipHash, new Date()), new Date());
    if (before.blocked) return { error: waitMessage(before.minutes), email };

    const [user] = await getDb()
      .select()
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);
    // Compare even when the email is unknown, so both mistakes take the same time.
    const passwordMatches = await verifyPassword(
      parsed.data.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !passwordMatches) {
      await recordLoginFailure(ipHash);
      const after = loginLimit(await recentLoginFailures(ipHash, new Date()), new Date());
      return { error: wrongPasswordMessage(after), email };
    }
    await createSession({ userId: user.id, email: user.email });
  } catch (error) {
    console.error("Sign-in failed:", error instanceof Error ? error.message : error);
    return { error: "We couldn't sign you in right now. Please try again in a minute.", email };
  }

  // Outside the try block: redirect() works by throwing, and catch would swallow it.
  redirect("/");
}

export async function logout(): Promise<void> {
  await deleteSession();
  redirect(LOGIN_PATH);
}
