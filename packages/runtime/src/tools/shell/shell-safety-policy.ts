/**
 * Shell safety plane — destructive commands and secret exposure.
 *
 * Every `shell_exec` is risk `medium`, so without this plane `rm -rf ~/projects`
 * and `ls` would raise the same prompt. Threat model: accidents and prompt
 * injection, with `rm -rf` and API-key leaks named explicitly.
 *
 * Every verdict is an ask with a visible warning, never a refusal:
 * `rm -rf node_modules` is everyday work and detection of destructive intent
 * is heuristic, so the answer has to be answerable.
 *
 * Two things this plane is NOT:
 *  - a sandbox. A determined attacker can spell any command differently. This
 *    catches accidents and the obvious injection, which is what it is for. The
 *    boundary for credential files is the OS sandbox (`sandbox/
 *    credential-deny.ts`); with one active, naming a credential file in the
 *    project raises no dialog, and this classification is only the courtesy
 *    that remains when there is no sandbox.
 *  - a secret scanner. `looksLikeSecretAssignment` recognises shapes, not
 *    secrets.
 */

import path from "node:path";

import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import {
  expandShellCommandSegments,
  segmentCommandWord
} from "../../sandbox/shell/shell-command-segments.js";
import { heredocDataLines, pipelineCodeReason, pipelinesOf } from "./shell-pipeline-code.js";
import { skipAssignmentsAndWrappers } from "../../sandbox/shell/shell-string-carriers.js";
import { CREDENTIAL_NAME_RE, credentialUseIsHarmless } from "./shell-credential-use.js";
import { shellWords, type ShellWord } from "../../sandbox/shell/shell-words.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { linkedWorktreeCommonDir } from "../../sandbox/git-protected-paths.js";
import { physicalPath, workspaceEntryRemovals } from "./shell-workspace-removal.js";
import { expandHome } from "../../workspace/workspace-path-resolve.js";
import {
  argvDestructiveReason,
  commandLineWords,
  commandOf,
  type CommandLine
} from "../../sandbox/shell/shell-safety-commands.js";
import {
  heredocStatementReason,
  pipedStatementReason,
  stdinStatementReason
} from "../../sandbox/shell/shell-safety-statements.js";
import type { ShellSafetyLevel } from "../../contracts/permission-types.js";

/** Where the command's target lives, when a target can be identified at all. */
export type ShellSafetyScope = "inside_workspace" | "outside_workspace" | "unknown";

export interface ShellSafetyVerdict {
  level: ShellSafetyLevel;
  scope: ShellSafetyScope;
  /** The segment that triggered it, for the prompt and the trace. */
  matched: string;
  /** Short reason in the base language (the model-facing block quotes it). */
  reason: string;
  /** The catalog phrase `reason` renders — the dialog shows it in the UI language. */
  reasonPhrase?: DisplayPhrase;
  /** The segment names a credential file, which the OS sandbox closes to the shell. */
  credentialFile?: true;
  /** The only destructive parts are `rm` commands of entries below the workspace root (`shell-workspace-removal.ts`). */
  workspaceRemoval?: true;
}

/** Where the chat's shell starts and what it may write beyond the workspace (its working folder and granted folders). */
export interface ShellReach {
  /** The directory the chat's shell starts in; the workspace root when absent. */
  startDirectory?: string | undefined;
  /** The call's own `working_directory`, read from the start directory. */
  workingDirectory?: string | undefined;
  writeRoots?: readonly string[] | undefined;
}

function reasonOf(key: StepProseKey): Pick<ShellSafetyVerdict, "reason" | "reasonPhrase"> {
  const reasonPhrase = phrase(key);
  return { reason: renderBasePhrase(reasonPhrase), reasonPhrase };
}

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
function dumpsEnvironment(pipelineText: string): boolean {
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

/** Secret exposure decided from the segment's parsed command: a printed credential variable, a macOS credential tool. */
function secretCommandReason(segment: string): StepProseKey | null {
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

const WRITE_REDIRECT_RE = />>?\s*[^\s|&;]+/;

export function looksLikeSecretAssignment(text: string): boolean {
  return SECRET_ASSIGNMENT_RE.test(text);
}

/** The segment as the shell reads it: `'rm' -rf`, `r\m` and `$'\x72m'` are all `rm`. */
function dequotedSegment(segment: string): string {
  return shellWords(segment)
    .map((word) => word.text)
    .join(" ");
}

/** Words after the command word, flags dropped. */
function commandOperands(segment: string): ShellWord[] {
  const words = shellWords(segment);
  const command = segmentCommandWord(dequotedSegment(segment));
  const at = words.findIndex(
    (word) => (word.text.split("/").pop() ?? word.text).toLowerCase() === command
  );
  const operands: ShellWord[] = [];
  let flagsEnded = false;
  for (const word of words.slice(at + 1)) {
    if (!flagsEnded && word.text === "--") flagsEnded = true;
    else if (flagsEnded || !word.text.startsWith("-")) operands.push(word);
  }
  return operands;
}

/** `inner` is `outer` or lies below it. */
function holdsPath(outer: string, inner: string): boolean {
  return (
    inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : `${outer}${path.sep}`)
  );
}

/**
 * A path as spelled and through its symlinks, in one letter case and one
 * Unicode form: `/tmp/x` and `/private/tmp/x`, `/Users` and `/USERS` name the
 * same folder on the file systems Mokun runs on. Folding may only add matches,
 * and a match here means "ask".
 */
function comparablePaths(absolute: string): string[] {
  return [absolute, canonicalizeSandboxPath(absolute)].map((entry) =>
    entry.normalize("NFC").toLowerCase()
  );
}

/**
 * The operand names a place apart from every folder the shell may write:
 * neither in one nor around one (`~`, `/`, a parent folder hold the workspace,
 * and deleting them deletes it). Only an absolute or home path proves that;
 * where a relative one points depends on the directory the command runs in.
 */
function operandIsOutside(operand: ShellWord, writable: readonly string[]): boolean {
  if (operand.expands) return false;
  const spelled = expandHome(operand.text);
  if (!path.isAbsolute(spelled)) return false;
  const targets = [path.resolve(spelled), physicalPath(path.sep, spelled)].flatMap(comparablePaths);
  return writable.every((root) =>
    comparablePaths(root).every((folder) =>
      targets.every((target) => !holdsPath(folder, target) && !holdsPath(target, folder))
    )
  );
}

/**
 * Where the segment's targets live. `outside_workspace` only when EVERY
 * operand is provably outside the workspace and the chat's other write roots:
 * one inside, relative or unresolvable operand (`rm -rf src /dev/null`) keeps
 * the segment as dangerous as its worst target.
 */
function targetScope(segment: string, writable: readonly string[]): ShellSafetyScope {
  const tokens = segment.match(/(?:^|\s)(~?\/[^\s;|&]*|\.\.\/[^\s;|&]*)/g);
  if (!tokens || tokens.length === 0) return "unknown";
  const operands = commandOperands(segment);
  if (operands.length === 0) return "unknown";
  return operands.every((operand) => operandIsOutside(operand, writable))
    ? "outside_workspace"
    : "inside_workspace";
}

function destructiveVerdict(
  matched: string,
  reason: StepProseKey,
  writable: readonly string[]
): ShellSafetyVerdict {
  return {
    level: "destructive",
    scope: targetScope(matched, writable),
    matched,
    ...reasonOf(reason)
  };
}

/**
 * Classify one shell command.
 *
 * Segment-wise, like `isShellCommandAllowed`: a compound command is exactly as
 * dangerous as its most dangerous part. Every rule reads the parsed command (the
 * program and its own arguments); the same words as another program's argument
 * are data. Code in other languages (`python -c`, `node -e`) and a program named
 * by an expansion (`$RM -rf x`) are not read: the OS sandbox is the boundary there.
 */
export function classifyShellSafety(
  command: string,
  workspaceRoot: string,
  reach: ShellReach = {}
): ShellSafetyVerdict {
  // A linked worktree's git dir is a write root of the sandbox too: a delete there is not held.
  const worktreeGitDir = linkedWorktreeCommonDir(workspaceRoot);
  const writable = [
    path.resolve(workspaceRoot),
    ...(reach.writeRoots ?? []),
    ...(worktreeGitDir ? [worktreeGitDir] : [])
  ];
  const none: ShellSafetyVerdict = { level: "none", scope: "unknown", matched: "", reason: "" };
  const trimmed = command.trim();
  if (!trimmed) return none;

  // Expanded: a compound command is as dangerous as its most dangerous part,
  // and that part may sit inside a substitution — `echo $(rm -rf ~)`.
  const segments = expandShellCommandSegments(trimmed);
  const candidates = segments.length > 0 ? segments : [trimmed];
  const dataLines = heredocDataLines(trimmed);
  const commands = candidates.filter((segment) => !dataLines.has(segment.trim()));
  const pipelines = expandShellCommandSegments(trimmed, { splitPipes: false }).filter(
    (pipeline) => !dataLines.has(pipeline.trim())
  );

  for (const pipeline of pipelines) {
    const reason = pipelineCodeReason(pipeline);
    if (reason) return destructiveVerdict(pipeline, reason, writable);
  }

  // Writing a credential-shaped literal into a file — the one hard block.
  for (const segment of candidates) {
    if (WRITE_REDIRECT_RE.test(segment) && looksLikeSecretAssignment(segment)) {
      return {
        level: "secret_write",
        scope: targetScope(segment, writable),
        matched: segment,
        ...reasonOf("ask.safety_reason.secret_into_file")
      };
    }
  }

  // A delete of workspace entries is the least finding: any other part of the line outranks it.
  const removals = workspaceEntryRemovals(
    trimmed,
    workspaceRoot,
    path.resolve(reach.startDirectory ?? workspaceRoot, reach.workingDirectory ?? ".")
  );
  let removal: ShellSafetyVerdict | undefined;
  for (const segment of commands) {
    const reason = argvDestructiveReason(segment);
    if (!reason) continue;
    const verdict = destructiveVerdict(segment, reason, writable);
    if (!removals.has(segment)) return verdict;
    removal ??= { ...verdict, workspaceRemoval: true };
  }
  const fed = pipedStatementReason(trimmed) ?? heredocStatementReason(trimmed);
  if (fed) return destructiveVerdict(fed.matched, fed.reason, writable);

  const exposure = (matched: string, reason: StepProseKey, credentialFile?: true) => ({
    level: "secret_exposure" as const,
    scope: targetScope(matched, writable),
    matched,
    ...reasonOf(reason),
    ...(credentialFile ? { credentialFile } : {})
  });
  for (const pipeline of pipelines) {
    if (dumpsEnvironment(pipeline)) return exposure(pipeline, "ask.safety_reason.dumps_env");
  }
  const piped = shellWords(trimmed).some((word) => word.text === "|");
  for (const segment of candidates) {
    const reason = dataLines.has(segment.trim()) ? null : secretCommandReason(segment);
    if (reason) return exposure(segment, reason);
    const dequoted = dequotedSegment(segment);
    for (const { re, reason: fileReason, unlessHarmless } of CREDENTIAL_FILE_PATTERNS) {
      const named = re.test(segment) || (unlessHarmless === true && re.test(dequoted));
      if (named && !(unlessHarmless && credentialUseIsHarmless(segment, piped))) {
        return exposure(segment, fileReason, true);
      }
    }
  }

  return removal ?? none;
}

const SAFETY_SEVERITY: Record<ShellSafetyLevel, number> = {
  none: 0,
  secret_exposure: 1,
  destructive: 2,
  secret_write: 3
};

/**
 * Classify text written to a running task's stdin. Input to an interactive
 * shell/REPL is executed line by line, so each line is classified as a
 * command and the most severe verdict wins — stdin is not a side door past
 * the classification `shell_exec` gets.
 */
export function classifyShellStdinSafety(input: string, workspaceRoot: string): ShellSafetyVerdict {
  let worst = classifyShellSafety("", workspaceRoot);
  for (const line of input.split(/\r?\n/)) {
    const verdict = classifyShellSafety(line, workspaceRoot);
    if (SAFETY_SEVERITY[verdict.level] > SAFETY_SEVERITY[worst.level]) worst = verdict;
  }
  // The reader of stdin is unknown (it may be a database shell), so a bare
  // statement line counts as one.
  const statement = stdinStatementReason(input);
  if (statement && SAFETY_SEVERITY.destructive > SAFETY_SEVERITY[worst.level]) {
    return destructiveVerdict(input.trim(), statement, [path.resolve(workspaceRoot)]);
  }
  return worst;
}

/**
 * May this command ever be remembered as "always allow"?
 *
 * No, for anything this plane flags. Habituation is the actual risk with a
 * destructive command: the danger is not the first prompt, it is the fiftieth
 * click. A permanent allowance removes exactly the moment that protects you.
 */
export function isPermanentlyAllowable(verdict: ShellSafetyVerdict): boolean {
  return verdict.level === "none";
}

/**
 * When OS sandbox is active, path-escape destructives are structurally blocked —
 * demote to telemetry-only (no permission prompt). So is a plain `rm` of
 * entries below the workspace root: the sandbox bounds it and the shell
 * snapshot restores what git tracks or would track. Secret write and every
 * other in-workspace destructive still require human confirmation.
 *
 * A credential file named inside the project needs no dialog either: the
 * sandbox denies reading it however the command is spelled, and the user is
 * asked at the escalation instead. The classification is a courtesy, never the
 * boundary: it stays the best available guard without a sandbox, and for a
 * credential file outside the project (the sandbox grants no read roots there)
 * and for the other secret patterns (environment dumps, keychain tools), which
 * the sandbox does not close.
 */
export function isShellSafetyPromptRequired(
  verdict: ShellSafetyVerdict,
  osSandboxActive: boolean
): boolean {
  if (verdict.level === "none") return false;
  if (verdict.level === "secret_write") return true;
  if (
    osSandboxActive &&
    verdict.level === "destructive" &&
    (verdict.scope === "outside_workspace" || verdict.workspaceRemoval === true)
  ) {
    return false;
  }
  if (
    osSandboxActive &&
    verdict.level === "secret_exposure" &&
    verdict.credentialFile === true &&
    verdict.scope !== "outside_workspace"
  ) {
    return false;
  }
  return true;
}

/** Effective flag for permission UI — false when sandbox demotes the verdict. */
export function isShellSafetyFlagged(
  verdict: ShellSafetyVerdict,
  osSandboxActive: boolean
): boolean {
  return isShellSafetyPromptRequired(verdict, osSandboxActive);
}

/** The dialog's warning as a catalog phrase; undefined when nothing was flagged. */
export function shellSafetyWarningPhrase(verdict: ShellSafetyVerdict): DisplayPhrase | undefined {
  if (verdict.level === "none") return undefined;
  const where =
    verdict.scope === "outside_workspace"
      ? "_outside"
      : verdict.scope === "inside_workspace"
        ? "_inside"
        : "";
  return phrase(`ask.safety.${verdict.level}${where}` as StepProseKey, {
    reason: verdict.reasonPhrase ?? textPhrase(verdict.reason)
  });
}

/**
 * Warning line for the confirmation dialog in the base language (the
 * model-facing shell-safety block quotes it). Empty when nothing was flagged.
 */
export function buildShellSafetyWarning(verdict: ShellSafetyVerdict): string {
  const warning = shellSafetyWarningPhrase(verdict);
  return warning ? renderBasePhrase(warning) : "";
}

export type { ShellSafetyLevel };
