import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { envSecret, hint, scanFolder, scanLine, scanText, secretsFromEnv } from "./secret-scan";

// Every value below is FAKE. Each one is built from pieces so that this file does not look like a
// leaked key itself (to this scanner when it is run on the repository, or to GitHub's push check).
const make = (...parts: string[]) => parts.join("");
const body = (length: number) => "Ab1Cd2Ef3Gh4Ij5Kl6Mn7Op8Qr9St0UvWx1Yz2".repeat(3).slice(0, length);

const FAKE = {
  google: make("AI", "za", body(35)),
  groq: make("gsk", "_", body(40)),
  tavily: make("tvly", "-", "dev-", body(28)),
  cal: make("cal", "_live", "_", body(32)),
  openai: make("sk", "-", "proj-", body(40)),
  mistral: make("mstrl", "_", body(32)),
  password: "Zq8vLm3nXw5tRb7k",
  jwt: make("ey", "J", "hbGciOiJIUzI1NiJ9", ".", "ey", "J", "zdWIiOiIxMjM0NTY3ODkwIn0", ".", "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV"),
};
const databaseUrl = (kind: "postgres" | "postgresql") => make(kind, "://", "app_user", ":", FAKE.password, "@", "db.example.com/main");

describe("key patterns", () => {
  const cases: [string, string, string][] = [
    ["Google API key (AIza...)", FAKE.google, "AIza..."],
    ["Groq key (gsk_...)", FAKE.groq, "gsk_..."],
    ["Tavily key (tvly-...)", FAKE.tavily, "tvly..."],
    ["Cal.com key (cal_live_...)", FAKE.cal, "cal_..."],
    ["API key (sk-...)", FAKE.openai, "sk-p..."],
    ["Mistral key (mstrl_...)", FAKE.mistral, "mstr..."],
    ["JWT-looking token", FAKE.jwt, "eyJh..."],
  ];

  it.each(cases)("finds a %s and shows only its first 4 characters", (name, secret, expectedHint) => {
    const hits = scanLine(`the value is ${secret} and then more text`, []);
    expect(hits).toEqual([{ what: name, hint: expectedHint }]);
    expect(JSON.stringify(hits)).not.toContain(secret);
  });

  it.each(["postgres", "postgresql"] as const)("finds a %s:// address with a password, and shows the password's first 4 characters", (kind) => {
    const hits = scanLine(`DATABASE_URL="${databaseUrl(kind)}"`, []);
    expect(hits).toEqual([{ what: "Database address with a password", hint: "Zq8v..." }]);
    expect(JSON.stringify(hits)).not.toContain(FAKE.password);
  });

  it("finds a key that starts a line inside a JSON file (after the two characters backslash and n)", () => {
    const line = JSON.stringify({ text: `first line\n${FAKE.openai}` });
    expect(line).toContain("\\nsk-"); // the line break really is written as \n here
    expect(scanLine(line, [])).toHaveLength(1);
  });

  it("reports a key once, even if it appears twice on the line", () => {
    expect(scanLine(`${FAKE.groq} ... ${FAKE.groq}`, [])).toHaveLength(1);
  });

  it("does not report ordinary text", () => {
    const harmless = [
      "A risk-adjusted-performance-measure-for-the-whole-team is not a key.",
      "task-management-and-scheduling-for-the-sales-team",
      "postgres://localhost:5432/ledgerwise", // no password
      "postgresql://app_user@db.example.com/main", // no password
      "AIza is how Google keys start", // far too short
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0", // two parts only: not a token
      "const key = process.env.GROQ_API_KEY;",
      "tvly- and gsk_ and mstrl_ are only prefixes",
    ];
    for (const text of harmless) expect(scanLine(text, []), text).toEqual([]);
  });
});

describe("values from .env.local", () => {
  const secrets = [envSecret("GROQ_API_KEY", FAKE.groq), envSecret("DEMO_USER_PASSWORD", FAKE.password)];

  it("finds a current value by its variable name, with the first 4 characters only", () => {
    const hits = scanLine(`login with ${FAKE.password} please`, secrets);
    expect(hits).toEqual([{ what: "DEMO_USER_PASSWORD", hint: "Zq8v..." }]);
    expect(JSON.stringify(hits)).not.toContain(FAKE.password);
  });

  it("names the variable instead of reporting the same key twice (once by name, once by pattern)", () => {
    expect(scanLine(`key=${FAKE.groq}`, secrets)).toEqual([{ what: "GROQ_API_KEY", hint: "gsk_..." }]);
  });

  it("finds a value that was written into a JSON string with escapes", () => {
    const tricky = envSecret("DEMO_USER_PASSWORD", 'pa"ss\\word-1234');
    const line = JSON.stringify({ message: "my password is pa\"ss\\word-1234" });
    expect(line).not.toContain('pa"ss\\word-1234'); // as stored in the file, the characters are escaped
    expect(scanLine(line, [tricky])).toEqual([{ what: "DEMO_USER_PASSWORD", hint: "pa\"s..." }]);
  });

  it("finds nothing when no value is on the line", () => {
    expect(scanLine("nothing secret here", secrets)).toEqual([]);
  });

  it("reads a .env file: skips empty values and values shorter than 8 characters, and lists the short ones by name", () => {
    const content = ["# a comment", `GROQ_API_KEY=${FAKE.groq}`, "PORT=3000", "EMPTY=", 'CAL_USERNAME="some-user-name"'].join("\n");
    const { secrets: read, tooShort } = secretsFromEnv(content);
    // Sorted by name: the order of the variables is not part of what is promised.
    expect(read.map((secret) => [secret.name, secret.value]).sort()).toEqual([
      ["CAL_USERNAME", "some-user-name"], // quotes are not part of the value
      ["GROQ_API_KEY", FAKE.groq],
    ]);
    expect(tooShort).toEqual(["PORT"]);
  });
});

describe("hint", () => {
  it("is the first 4 characters and three dots", () => {
    expect(hint("abcdefghij")).toBe("abcd...");
  });
});

describe("scanText", () => {
  it("gives the line number of each finding, counting from 1, with Windows line endings too", () => {
    const text = `first\r\nsecond ${FAKE.google}\r\nthird\r\nfourth ${FAKE.mistral}\r\n`;
    const findings = scanText(text, [], "notes.txt");
    expect(findings.map((f) => [f.file, f.line, f.what])).toEqual([
      ["notes.txt", 2, "Google API key (AIza...)"],
      ["notes.txt", 4, "Mistral key (mstrl_...)"],
    ]);
  });
});

describe("scanFolder", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "scan-secrets-test-"));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const write = (relative: string, content: string | Buffer) => {
    const full = path.join(folder, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
    return full;
  };

  it("reads every file in every sub folder, and reports file, line and kind but never the secret", () => {
    write("readme.md", `# Notes\nkey: ${FAKE.google}\n`);
    write("logs/deep/session.jsonl", `${JSON.stringify({ text: `use ${FAKE.tavily}` })}\n${JSON.stringify({ text: "clean" })}\n`);
    write("clean.txt", "nothing to see\n");
    const secrets = [envSecret("DEMO_USER_PASSWORD", FAKE.password)];
    write("logs/login.txt", `password ${FAKE.password}\n`);

    const result = scanFolder(folder, secrets);
    const found = result.findings.map((f) => [path.relative(folder, f.file).split(path.sep).join("/"), f.line, f.what, f.hint]);
    expect(found).toEqual([
      ["logs/deep/session.jsonl", 1, "Tavily key (tvly-...)", "tvly..."],
      ["logs/login.txt", 1, "DEMO_USER_PASSWORD", "Zq8v..."],
      ["readme.md", 2, "Google API key (AIza...)", "AIza..."],
    ]);
    expect(result.filesScanned).toBe(4);
    const printed = JSON.stringify(result.findings);
    for (const secret of [FAKE.google, FAKE.tavily, FAKE.password]) expect(printed).not.toContain(secret);
  });

  it("leaves out node_modules, .git and .next, the files it is told to skip, and binary files (which it lists)", () => {
    write("node_modules/pkg/index.js", `const key = "${FAKE.groq}";`);
    write(".git/config", FAKE.groq);
    write(".next/cache.txt", FAKE.groq);
    const envFile = write(".env.local", `GROQ_API_KEY=${FAKE.groq}\n`);
    const image = write("logo.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, ...Buffer.from(FAKE.groq)]));

    const result = scanFolder(folder, [envSecret("GROQ_API_KEY", FAKE.groq)], [envFile]);
    expect(result.findings).toEqual([]);
    expect(result.filesScanned).toBe(0);
    expect(result.binaryFiles).toEqual([image]);
  });
});
