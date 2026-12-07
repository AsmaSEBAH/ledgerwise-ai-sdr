// Looks for secrets in a folder before it is shared or published (session logs, exports, the repo).
// It says WHERE a secret is and WHICH kind it is. It never returns the secret itself: only the
// first 4 characters, then "...". That is why nothing here ever puts a matched value in a result.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

// ---------- What counts as a secret ----------

/** Values shorter than this are not checked: they match everywhere ("true", "3000") and 4 characters would give half away. */
export const MIN_VALUE_LENGTH = 8;

/** Where a key may start: not in the middle of a word, so "task-..." is not read as an "sk-" key. */
const EDGE = "(?<![0-9A-Za-z])";

type Pattern = { name: string; regex: RegExp; /** Which part of the match is the secret (default: all of it). */ group?: number };

const PATTERNS: Pattern[] = [
  { name: "Google API key (AIza...)", regex: new RegExp(`${EDGE}AIza[0-9A-Za-z_-]{30,}`, "g") },
  { name: "Groq key (gsk_...)", regex: new RegExp(`${EDGE}gsk_[0-9A-Za-z]{20,}`, "g") },
  { name: "Tavily key (tvly-...)", regex: new RegExp(`${EDGE}tvly-[0-9A-Za-z_-]{16,}`, "g") },
  { name: "Cal.com key (cal_live_...)", regex: new RegExp(`${EDGE}cal_live_[0-9A-Za-z_]{16,}`, "g") },
  { name: "API key (sk-...)", regex: new RegExp(`${EDGE}sk-[0-9A-Za-z_-]{20,}`, "g") },
  { name: "Mistral key (mstrl_...)", regex: new RegExp(`${EDGE}mstrl_[0-9A-Za-z]{16,}`, "g") },
  // Only a URL that has a password in it ("user:password@host"). The password is the secret.
  { name: "Database address with a password", regex: /postgres(?:ql)?:\/\/[^\s:@/'"]+:([^\s@/'"]+)@/g, group: 1 },
  // A JWT is three base64url parts; the first two are JSON, so both start with "eyJ".
  { name: "JWT-looking token", regex: new RegExp(`${EDGE}eyJ[0-9A-Za-z_-]{8,}\\.eyJ[0-9A-Za-z_-]{8,}\\.[0-9A-Za-z_-]{8,}`, "g") },
];

// ---------- Values from .env.local ----------

/** A current value from .env.local. `forms` are the ways it can appear in a file: as is, and inside a JSON string. */
export type EnvSecret = { name: string; value: string; forms: string[] };

export function envSecret(name: string, value: string): EnvSecret {
  // Session logs are JSON lines: a value with a quote or a backslash is stored with escapes.
  const escaped = JSON.stringify(value).slice(1, -1);
  return { name, value, forms: escaped === value ? [value] : [value, escaped] };
}

/** Reads the text of a .env file. `tooShort` lists the variables that are not checked, by name only. */
export function secretsFromEnv(content: string): { secrets: EnvSecret[]; tooShort: string[] } {
  const secrets: EnvSecret[] = [];
  const tooShort: string[] = [];
  for (const [name, value] of Object.entries(parseEnv(content))) {
    if (!value) continue; // empty: nothing to leak
    if (value.length < MIN_VALUE_LENGTH) tooShort.push(name);
    else secrets.push(envSecret(name, value));
  }
  return { secrets, tooShort };
}

// ---------- Scanning ----------

/** Never the secret: the first 4 characters and "...". */
export const hint = (secret: string): string => `${secret.slice(0, 4)}...`;

/** What was found on one line: which variable or pattern, and the hint. */
export type Hit = { what: string; hint: string };

export function scanLine(line: string, secrets: EnvSecret[]): Hit[] {
  const hits = new Map<string, Hit>(); // one hit per kind and secret, even if it appears twice on the line
  const named: string[] = [];

  for (const secret of secrets) {
    if (!secret.forms.some((form) => line.includes(form))) continue;
    hits.set(`${secret.name}|${secret.value}`, { what: secret.name, hint: hint(secret.value) });
    named.push(secret.value);
  }

  // In a JSON file a line break is the two characters \n. Turn those into spaces (same length) so a
  // key that starts a line still has a clean left edge.
  const text = line.replace(/\\[nrt]/g, "  ");
  for (const pattern of PATTERNS) {
    for (const match of text.matchAll(pattern.regex)) {
      const secret = match[pattern.group ?? 0];
      // The variable name tells more than the pattern name, so a value already named is not reported twice.
      if (named.some((value) => value.includes(secret) || secret.includes(value))) continue;
      hits.set(`${pattern.name}|${secret}`, { what: pattern.name, hint: hint(secret) });
    }
  }
  return [...hits.values()];
}

export type Finding = Hit & { file: string; line: number };

export function scanText(text: string, secrets: EnvSecret[], file: string): Finding[] {
  const findings: Finding[] = [];
  text.split("\n").forEach((line, index) => {
    for (const hit of scanLine(line, secrets)) findings.push({ ...hit, file, line: index + 1 });
  });
  return findings;
}

export type ScanResult = { findings: Finding[]; filesScanned: number; binaryFiles: string[] };

/** Folders that are not our files: installed packages, git's own storage and build output. */
const SKIPPED_FOLDERS = new Set(["node_modules", ".git", ".next"]);

function listFiles(folder: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full); // links are not followed, so a loop cannot trap us
  }
  return files;
}

/**
 * Reads every file under `root`. `skipFiles` are files left out on purpose (the .env.local that
 * the values came from, which holds every secret by definition).
 */
export function scanFolder(root: string, secrets: EnvSecret[], skipFiles: string[] = []): ScanResult {
  const result: ScanResult = { findings: [], filesScanned: 0, binaryFiles: [] };
  for (const file of listFiles(root)) {
    if (skipFiles.some((skip) => path.relative(skip, file) === "")) continue;
    const bytes = readFileSync(file);
    // A zero byte in the first 8 KB means an image, archive or similar: there are no lines to read.
    if (bytes.subarray(0, 8000).includes(0)) {
      result.binaryFiles.push(file);
      continue;
    }
    result.filesScanned += 1;
    result.findings.push(...scanText(bytes.toString("utf8"), secrets, file));
  }
  return result;
}
