// Error text can end up in the database (llm_calls.error) and in the console. This removes the
// value of every secret setting from such text first, in case a provider echoes it back.
// No "server-only" import on purpose: scripts use it too.

const SECRET_VARIABLES = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "AUTH_SECRET",
  "DEMO_USER_PASSWORD",
  "MISTRAL_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GROQ_API_KEY",
  "TAVILY_API_KEY",
  "CAL_API_KEY",
];

export function hideSecrets(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let safe = text;
  for (const name of SECRET_VARIABLES) {
    const value = env[name];
    // Very short values would blank out ordinary words, so only real secrets are matched.
    if (value && value.length >= 6) safe = safe.split(value).join("[hidden]");
  }
  return safe;
}
