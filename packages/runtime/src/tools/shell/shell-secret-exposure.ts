/**
 * What of a command would put a secret in front of the model or into a file:
 * a named credential file, an unfiltered environment dump, a printed credential
 * variable, a macOS credential tool, a key-shaped literal. The verdict and its
 * ranking are `shell-safety-policy.ts`.
 */

import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import { skipAssignmentsAndWrappers } from "../../sandbox/shell/shell-string-carriers.js";
import type { ShellWord } from "../../sandbox/shell/shell-words.js";
import {
  commandLineWords,
  commandOf,
  type CommandLine
} from "../../sandbox/shell/shell-safety-commands.js";
import { CREDENTIAL_NAME_RE, credentialUseIsHarmless } from "./shell-credential-use.js";
import { pipelinesOf } from "./shell-pipeline-code.js";
import { dequotedSegment } from "./shell-target-scope.js";

/**
 * Credential files named in a command's text. The names are file names, so they
 * are read from the segment as text; every other secret rule reads the parsed
 * command (`secretCommandReason`, `dumpsEnvironment`).
 */
const CREDENTIAL_FILE_PATTERNS: Array<{
  re: RegExp;
  reason: StepProseKey;
  /** The match is only a name: shell structure may prove the content is never read. */
  unlessHarmless?: true;
}> = [
  {
    re: CREDENTIAL_NAME_RE,
    reason: "ask.safety_reason.reads_credentials_file",
    unlessHarmless: true
  },
  { re: /\.(pem|p12|pfx|keystore)\b/i, reason: "ask.safety_reason.reads_key_file" }
];

/** A variable-name part that marks the variable as a credential (`API_KEY`, `GITHUB_TOKEN`, `DB_PASSWORD`); `PASSWORD_MIN_LENGTH` counts, it cannot be told from a secret by its name. */
const CREDENTIAL_PARTS = new Set(
  "KEY TOKEN SECRET SECRETS PASSWORD PASSWD PASSPHRASE CREDENTIAL CREDENTIALS APIKEY ACCESSKEY".split(
    " "
  )
);
const VARIABLE_REFERENCE = /\$\{?([A-Za-z_][A-Za-z0-9_]*)/g;

const namesCredential = (variable: string): boolean =>
  variable
    .toUpperCase()
    .split("_")
    .some((part) => CREDENTIAL_PARTS.has(part));

/** A grep pattern that would match credential variables (it is a substring match, so `PASS` counts). */
function patternNamesCredential(pattern: string): boolean {
  const upper = pattern.toUpperCase();
  const parts = [...CREDENTIAL_PARTS];
  return (
    parts.some((part) => upper.includes(part)) ||
    (upper.match(/[A-Z]{3,}/g) ?? []).some((run) => parts.some((part) => part.includes(run)))
  );
}

const GREP_PROGRAMS = new Set(["grep", "egrep", "fgrep", "rg"]);

/** Does this pipeline stage keep the environment dump from reaching the model whole? */
function filtersEnvironment(line: CommandLine | null): boolean {
  if (!line) return false;
  if (line.word === "wc") return true;
  if (!GREP_PROGRAMS.has(line.word)) return false;
  const patterns: string[] = [];
  let counting = false;
  let explicit = false;
  for (let i = 0; i < line.args.length; i += 1) {
    const arg = line.args[i]!;
    if (arg === "--invert-match" || arg === "--file" || arg.startsWith("--file=")) return false;
    if (/^--(?:count|quiet|silent|files-with-matches)$/.test(arg)) counting = true;
    else if (arg === "--regexp") patterns.push(line.args[++i] ?? "");
    else if (arg.startsWith("--regexp=")) patterns.push(arg.slice("--regexp=".length));
    else if (arg.startsWith("--")) continue;
    else if (/^-[A-Za-z]/.test(arg)) {
      const cluster = arg.slice(1);
      if (/[vf]/.test(cluster)) return false;
      counting ||= /[cqlL]/.test(cluster);
      if (cluster.endsWith("e")) {
        explicit = true;
        patterns.push(line.args[++i] ?? "");
      } else if (/[ABCm]$/.test(cluster)) i += 1;
    } else if (!explicit && patterns.length === 0) patterns.push(arg);
  }
  if (counting) return true;
  return (
    patterns.length > 0 &&
    patterns.every((p) => /[A-Za-z0-9]/.test(p) && !patternNamesCredential(p))
  );
}

/** `env` / `printenv` with no arguments (also behind wrappers: `sudo env`). */
function printsWholeEnvironment(words: ShellWord[]): boolean {
  const texts = words.map((word) => word.text);
  const at = skipAssignmentsAndWrappers(texts, 0);
  if (at < words.length) {
    const line = commandOf(words);
    return line?.word === "printenv" && line.args.length === 0;
  }
  const carriers = texts.map((text) => (text.split("/").pop() ?? text).toLowerCase());
  return carriers.includes("env") && !carriers.includes("command");
}

/** An environment dump whose output reaches the model unfiltered: alone, or through programs that pass lines on. */
export function dumpsEnvironment(pipelineText: string): boolean {
  return pipelinesOf(pipelineText).some((stages) =>
    stages.some(
      (stage, i) =>
        printsWholeEnvironment(stage) &&
        !stages.slice(i + 1).some((s) => filtersEnvironment(commandOf(s)))
    )
  );
}

const MACOS_SECRET_TOOLS: Readonly<Record<string, (args: string[]) => StepProseKey | null>> = {
  security: (args) =>
    [
      "dump-keychain",
      "find-generic-password",
      "find-internet-password",
      "find-certificate"
    ].includes(args.find((arg) => !arg.startsWith("-")) ?? "")
      ? "ask.safety_reason.reads_keychain"
      : null,
  defaults: (args) =>
    ["read", "export", "find"].includes(args.find((arg) => !arg.startsWith("-")) ?? "")
      ? "ask.safety_reason.reads_defaults"
      : null,
  osascript: () => "ask.safety_reason.osascript",
  dscl: () => "ask.safety_reason.dscl",
  csrutil: (args) =>
    args.find((arg) => !arg.startsWith("-")) === "status" ? "ask.safety_reason.csrutil" : null,
  xattr: (args) =>
    args.some((arg) => /^-[A-Za-z]*p/.test(arg)) && args.some((arg) => /keychain|login/i.test(arg))
      ? "ask.safety_reason.xattr_keychain"
      : null
};

/** Programs that print the access token they are signed in with, by the words that do it. */
const TOKEN_PRINTERS: Readonly<Record<string, readonly string[]>> = {
  gh: ["auth token", "auth git-credential", "auth status --show-token", "auth status -t"],
  glab: ["auth token", "auth git-credential", "auth status --show-token", "auth status -t"],
  gcloud: ["auth print-access-token", "auth print-identity-token"],
  az: ["account get-access-token"],
  aws: ["ecr get-login-password", "configure export-credentials", "sts get-session-token"],
  git: ["credential fill"]
};

/** The words of one entry stand in the command in that order, whatever options lie between. */
function printsAccessToken(line: CommandLine): boolean {
  const printers = Object.hasOwn(TOKEN_PRINTERS, line.word) ? TOKEN_PRINTERS[line.word]! : [];
  return printers.some((entry) => {
    let from = 0;
    return entry.split(" ").every((word) => {
      const at = line.args.indexOf(word, from);
      from = at + 1;
      return at !== -1;
    });
  });
}

/** Secret exposure decided from the segment's parsed command: a printed credential variable, a tool that hands out a login. */
export function secretCommandReason(segment: string): StepProseKey | null {
  const line = commandOf(commandLineWords(segment));
  if (!line) return null;
  if (line.word === "echo" || line.word === "printf") {
    const printed = line.argWords.some(
      (word) =>
        word.expands &&
        [...word.text.matchAll(VARIABLE_REFERENCE)].some((m) => namesCredential(m[1]!))
    );
    if (printed) return "ask.safety_reason.prints_credential_var";
  }
  if (printsAccessToken(line)) return "ask.safety_reason.prints_access_token";
  const tool = Object.hasOwn(MACOS_SECRET_TOOLS, line.word)
    ? MACOS_SECRET_TOOLS[line.word]
    : undefined;
  return tool ? tool(line.args) : null;
}

/**
 * A literal that looks like a credential being written into a file.
 *
 * Shape-based: a KEY-ish name, an `=` or `:`, and a long opaque value. Recognises
 * the accident (pasting a working key into a config the model then commits), not
 * a determined leak.
 */
const SECRET_ASSIGNMENT_RE =
  /\b[A-Za-z0-9_]*(API[_-]?KEY|SECRET|TOKEN|PASSWORD|ACCESS[_-]?KEY)[A-Za-z0-9_]*\s*[=:]\s*["']?[A-Za-z0-9_\-/+]{20,}/i;

export function looksLikeSecretAssignment(text: string): boolean {
  return SECRET_ASSIGNMENT_RE.test(text);
}

/**
 * The credential file a segment names, as spelled or as the shell reads it; a
 * name whose content is provably never read does not count.
 */
export function credentialFileReason(segment: string, piped: boolean): StepProseKey | null {
  const dequoted = dequotedSegment(segment);
  for (const { re, reason, unlessHarmless } of CREDENTIAL_FILE_PATTERNS) {
    const named = re.test(segment) || (unlessHarmless === true && re.test(dequoted));
    if (named && !(unlessHarmless && credentialUseIsHarmless(segment, piped))) return reason;
  }
  return null;
}
