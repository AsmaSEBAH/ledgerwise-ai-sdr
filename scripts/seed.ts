// Creates what the app needs to start: the shared demo login and the settings row.
// Safe to run again and again: it only creates or fixes what is missing or out of date.
// It never prints the email or the password.
import "./load-env";
import { neon } from "@neondatabase/serverless";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import * as schema from "@/lib/db/schema";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;

  const missing = [
    !databaseUrl && "DATABASE_URL",
    !email && "DEMO_USER_EMAIL",
    !password && "DEMO_USER_PASSWORD",
  ].filter(Boolean);
  if (!databaseUrl || !email || !password) {
    console.error(`❌ Missing in .env.local: ${missing.join(", ")}`);
    process.exit(1);
  }

  // A separate client from src/lib/db: that one is marked server-only for the web app.
  const db = drizzle({ client: neon(databaseUrl), schema });

  // 1. The demo user
  const [existing] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!existing) {
    await db.insert(schema.users).values({ email, passwordHash: await hashPassword(password) });
    console.log("✅ Demo user: created");
  } else if (await verifyPassword(password, existing.passwordHash)) {
    console.log("✅ Demo user: already up to date");
  } else {
    await db
      .update(schema.users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(schema.users.id, existing.id));
    console.log("✅ Demo user: password updated to match DEMO_USER_PASSWORD");
  }

  // 2. The single settings row. Left alone if it exists, so a paused assistant stays paused.
  const inserted = await db
    .insert(schema.settings)
    .values({ id: 1 })
    .onConflictDoNothing()
    .returning({ id: schema.settings.id });
  console.log(
    inserted.length > 0
      ? "✅ Settings: created (assistant not paused)"
      : "✅ Settings: already there (left unchanged)",
  );
}

main().catch((error: unknown) => {
  console.error("❌ Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
