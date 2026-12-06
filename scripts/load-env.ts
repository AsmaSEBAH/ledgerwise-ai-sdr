import { existsSync } from "node:fs";

// Next.js reads .env.local by itself. Our scripts and drizzle-kit run outside Next.js,
// so they import this file first. It uses Node's built-in .env loader (no dotenv needed).
// Variables already set in the shell keep their value.
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}
