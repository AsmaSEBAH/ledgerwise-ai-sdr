// npm run scan:secrets -- <folder>
//
// Reads every file in the folder and reports each line that holds (a) a current value from
// .env.local or (b) something shaped like a known key. It prints the file, the line number, which
// variable or pattern matched, and the first 4 characters of the match followed by "...".
// It never prints a full value, and never the text of the line.
//
// Exit code: 0 = nothing found, 1 = something found, 2 = bad usage.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
// A relative import (not "@/...") so the script also runs from another folder.
import { MIN_VALUE_LENGTH, scanFolder, secretsFromEnv, type EnvSecret } from "../src/lib/security/secret-scan";

const ENV_FILE = path.resolve(".env.local");

function readEnvSecrets(): { secrets: EnvSecret[]; tooShort: string[]; found: boolean } {
  if (!existsSync(ENV_FILE)) return { secrets: [], tooShort: [], found: false };
  return { ...secretsFromEnv(readFileSync(ENV_FILE, "utf8")), found: true };
}

function main(): number {
  const folder = process.argv[2];
  if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) {
    console.error("Usage: npm run scan:secrets -- <folder>");
    return 2;
  }

  const env = readEnvSecrets();
  console.log(
    env.found
      ? `Checking ${env.secrets.length} values from .env.local, plus the known key patterns (values are never printed).`
      : "No .env.local here: only the known key patterns are checked.",
  );
  if (env.tooShort.length > 0) console.log(`Not checked, value shorter than ${MIN_VALUE_LENGTH} characters: ${env.tooShort.join(", ")}`);

  const result = scanFolder(folder, env.secrets, [ENV_FILE]);
  for (const finding of result.findings) {
    const file = path.relative(process.cwd(), finding.file).split(path.sep).join("/");
    console.log(`${file}:${finding.line}  ${finding.what}  ${finding.hint}`);
  }

  console.log(`\nRead ${result.filesScanned} files (skipped node_modules, .git and .next folders and .env.local itself).`);
  if (result.binaryFiles.length > 0) console.log(`Not read, binary: ${result.binaryFiles.length} file(s).`);
  console.log(result.findings.length === 0 ? "Nothing found." : `FOUND ${result.findings.length} place(s). Remove the secret, then rotate it if the file was ever shared.`);
  return result.findings.length === 0 ? 0 : 1;
}

process.exitCode = main();
