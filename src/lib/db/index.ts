import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

function createDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // Neon's HTTP driver: one HTTPS request per query, which suits serverless functions.
  return drizzle({ client: neon(url), schema });
}

let db: ReturnType<typeof createDb> | undefined;

/**
 * The database client, created on first use rather than when this file is imported.
 * That way `next build` never needs a database connection.
 */
export function getDb() {
  db ??= createDb();
  return db;
}
