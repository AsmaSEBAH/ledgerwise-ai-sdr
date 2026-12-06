import "./scripts/load-env";
import { defineConfig } from "drizzle-kit";

// Schema changes use the direct connection (no connection pooler) when it is set.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  throw new Error("Set DATABASE_URL (and ideally DATABASE_URL_UNPOOLED) in .env.local");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
  verbose: true,
});
