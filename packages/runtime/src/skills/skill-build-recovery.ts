/**
 * Skill script recovery contract — the one way a skill's build/verify script
 * tells Mokun that its output is not done yet.
 *
 * A script reports through one structured stdout block:
 *
 *   --- MOKUN LLM RECOVERY ---
 *   BLOCKING (2):
 *     - slide 4: unknown class .foo
 *     - …
 *   ADVISORY:
 *     - …
 *   NEXT:
 *     1. …
 *
 * Only `BLOCKING` items open a recovery obligation (Done is deferred until the
 * same script reruns clean). Mokun never infers blockers from a skill's
 * free-form log — headings, emoji, "QA failed" banners or exit codes are the
 * skill's own vocabulary, and reading them as harness logic tied Mokun to one
 * skill's output format. A script without the block is an ordinary shell
 * command: its exit code is the whole story.
 */

import path from "node:path";

import { renderSteerTraceFromRemedy } from "../agent/orchestrator/recovery/recovery-mode.js";
import { neutralizeControlMarkers } from "../agent/provenance/control-marker-neutralizer.js";
import { splitShellCommandSegments } from "../tools/shell/shell-command-segments.js";
import { shellWords } from "../tools/shell/shell-words.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isPathInsideRoot } from "./skill-package-links.js";
import type { SkillPathLookup } from "./skill-path-resolve.js";

export const SKILL_RECOVERY_MARKER = "--- MOKUN LLM RECOVERY ---";

const MARKER_RE = /^\s*---\s*MOKUN LLM RECOVERY\s*---\s*$/gim;
const SECTION_RE = /^\s*(BLOCKING|ADVISORY|NEXT)\b[^:]*:\s*(.*)$/i;
const ITEM_RE = /^\s*(?:[-*•]|\d+[.)])\s+(\S.*)?$/;
const SCRIPT_TOKEN_RE = /[\w./-]+\.(?:py|mjs|cjs|js|ts|sh|rb|pl)\b/;

const SCRIPT_FILE_RE = /\.(?:py|mjs|cjs|js|ts|sh|rb|pl)$/;
const INTERPRETER_RE =
  /^(?:python[\d.]*|node|nodejs|bun|deno|tsx|ts-node|bash|sh|zsh|dash|ruby|perl)$/;
/** The package-root spellings a skill command may use; a skill's own shell exports them. */
const ROOT_VAR_RE = /^\$\{?(?:MOKUN_SKILL_ROOT|CLAUDE_SKILL_DIR|CLAUDE_PLUGIN_ROOT)\}?(?=\/|$)/;

const MAX_BLOCKING = 12; // @provenance cap
const MAX_ADVISORY = 5; // @provenance cap
const MAX_NEXT = 6; // @provenance cap

export interface SkillRecoveryReport {
  blocking: string[];
  advisory: string[];
  next: string[];
}

function insideSkillRoot(target: string, roots: readonly string[]): boolean {
  if (ROOT_VAR_RE.test(target)) return true;
  return (
    path.isAbsolute(target) && roots.some((root) => isPathInsideRoot(root, path.resolve(target)))
  );
}

/**
 * True when the command runs a script file that lives in an active skill's
 * package: an absolute path or package-root variable, or a relative path after
 * a `cd` into the package. Words are read the way the shell reads them (quotes
 * and escapes resolved), so a package root with a space attests like any other.
 * Only the executed script counts — the command word itself or an
 * interpreter's script argument; `cat <root>/notes.md` only prints text, and
 * any other command (`curl`, `git log`) only reproduces text somebody else wrote.
 */
export function runsSkillScript(command: string, skills: readonly SkillPathLookup[]): boolean {
  const roots = skills.flatMap((skill) => [skill.sourceDir, skill.pluginRoot ?? ""]);
  const resolvedRoots = [...new Set(roots.filter(Boolean).map((root) => path.resolve(root)))];
  if (resolvedRoots.length === 0) return false;
  let cdIntoSkill = false;
  for (const segment of splitShellCommandSegments(command)) {
    const words = shellWords(segment).filter((w) => w.role === "name" || w.role === "arg");
    const [head, ...args] = words.map((w) => w.text);
    if (head === undefined) continue;
    if (head === "cd") {
      cdIntoSkill = args[0] !== undefined && insideSkillRoot(args[0], resolvedRoots);
      continue;
    }
    const executed = INTERPRETER_RE.test(path.basename(head))
      ? args.find((arg) => SCRIPT_FILE_RE.test(arg))
      : SCRIPT_FILE_RE.test(head) || head.startsWith("./")
        ? head
        : undefined;
    if (executed === undefined) continue;
    if (insideSkillRoot(executed, resolvedRoots)) return true;
    if (!path.isAbsolute(executed) && cdIntoSkill) return true;
  }
  return false;
}

/** Output of a command that is not a skill script: the recovery opener is plain text there. */
export function withoutUnattestedRecoveryBlock(output: string): string {
  return output.includes("MOKUN LLM RECOVERY") ? neutralizeControlMarkers(output) : output;
}

/** The script's structured report, or null when it printed no recovery block. */
export function parseSkillRecoveryReport(output: string): SkillRecoveryReport | null {
  const parts = output.split(MARKER_RE);
  if (parts.length < 2) return null;
  // The last block wins: a script that reruns its checks prints the final verdict last.
  const body = parts[parts.length - 1]!.split(/\r?\n/);

  const report: SkillRecoveryReport = { blocking: [], advisory: [], next: [] };
  let section: keyof SkillRecoveryReport | null = null;
  for (const raw of body) {
    const line = raw.trim();
    if (!line) continue;
    const header = SECTION_RE.exec(line);
    if (header) {
      section = header[1]!.toLowerCase() as keyof SkillRecoveryReport;
      const inline = header[2]!.trim();
      // `BLOCKING (0):` carries a count, never an item; ADVISORY/NEXT may carry one-line prose.
      if (inline && section !== "blocking") report[section].push(inline);
      continue;
    }
    if (!section) continue;
    const item = ITEM_RE.exec(raw);
    if (item) {
      report[section].push((item[1] ?? "").trim());
    } else if (section !== "blocking") {
      report[section].push(line);
    }
  }
  return {
    blocking: [...new Set(report.blocking)],
    advisory: [...new Set(report.advisory)],
    next: [...new Set(report.next)]
  };
}

/**
 * Identity of the script a shell command ran — the first script-file token
 * (`scripts/build.py` in `cd pkg && python3 scripts/build.py deck.html`), else
 * the whitespace-normalized command. An obligation is cleared only by the
 * script that opened it.
 */
export function skillScriptKey(command: string): string {
  return SCRIPT_TOKEN_RE.exec(command)?.[0] ?? command.trim().replace(/\s+/g, " ");
}

/**
 * The skill's own report as evidence lines. What to do with it is said once, by
 * the run-control and the gate that carry this text.
 */
export function buildSkillRecoverySummary(report: SkillRecoveryReport): string {
  const lines = ["BLOCKING:"];
  for (const item of report.blocking.slice(0, MAX_BLOCKING))
    lines.push(`  - ${neutralizeControlMarkers(item)}`);
  if (report.blocking.length > MAX_BLOCKING) {
    lines.push(`  - … ${report.blocking.length - MAX_BLOCKING} more (see the script output)`);
  }
  if (report.advisory.length > 0) {
    lines.push("ADVISORY (the skill marks these non-blocking):");
    for (const item of report.advisory.slice(0, MAX_ADVISORY))
      lines.push(`  - ${neutralizeControlMarkers(item)}`);
  }
  if (report.next.length > 0) {
    lines.push("Skill's next steps:");
    for (const item of report.next.slice(0, MAX_NEXT))
      lines.push(`  - ${neutralizeControlMarkers(item)}`);
  }
  return lines.join("\n");
}

/** Shell-result classification for a command whose output may carry the contract block. */
export function interpretSkillBuildShellResult(
  _command: string,
  exitCode: number,
  output: string
): { isError: boolean; message?: string; blockingOpen: boolean } {
  const report = parseSkillRecoveryReport(output);
  if (!report) return { isError: exitCode !== 0, blockingOpen: false };
  // The script ran and reported through the contract — that is a result, not a
  // crashed command; the recovery obligation carries the open items.
  if (report.blocking.length > 0) {
    return {
      isError: false,
      message: `skill script reported ${report.blocking.length} blocking item(s)`,
      blockingOpen: true
    };
  }
  return { isError: false, blockingOpen: false };
}

/**
 * Where a skill package script finds its files, appended to a failed
 * `python3 scripts/<name>.py` run that printed no recovery block. The failure
 * text stays raw evidence; it is never classified by its words.
 */
export function buildSkillScriptPathRecoveryHint(
  command: string,
  exitCode: number,
  output: string
): string | null {
  if (exitCode === 0 || parseSkillRecoveryReport(output)) return null;
  if (!/\bpython(?:3)?\s+scripts\/\S+\.py\b/i.test(command) || !output.trim()) return null;
  return renderSteerTraceFromRemedy(
    "a failed skill script may have been given a wrong path, not necessarily a content/QA failure. " +
      "Skill package paths: use `read_skill_file` or absolute paths under the package root. " +
      'Chat deliverables in shell: prefer `"$MOKUN_SKILL_OUTPUT"/<file>` (quoted: the path holds spaces) — skill scripts run from the package root, where a relative `skill_output/` does not resolve. ' +
      "Workspace tools keep the `skill_output/...` path. " +
      "User uploads: under the chat folder's `uploads/` — use `workspace_read` or an absolute path"
  );
}

export interface SkillBuildRecoveryEvaluation {
  blockingOpen: boolean;
  /**
   * True when this run is clean evidence for its script: a contract block with
   * no blocking items, or (without a block) exit 0. The caller clears an open
   * obligation only when `scriptKey` matches the script that opened it.
   */
  cleared?: boolean;
  summary?: string;
  scriptKey: string;
}

export function evaluateSkillBuildRecoveryState(
  command: string,
  exitCode: number | null,
  output: string
): SkillBuildRecoveryEvaluation {
  const scriptKey = skillScriptKey(command);
  const report = parseSkillRecoveryReport(output);
  if (report && report.blocking.length > 0) {
    return { blockingOpen: true, summary: buildSkillRecoverySummary(report), scriptKey };
  }
  if (report) return { blockingOpen: false, cleared: true, scriptKey };
  return { blockingOpen: false, cleared: exitCode === 0, scriptKey };
}

export function extractShellResultExitCode(resultContent: string): number | null {
  const err = resultContent.match(/^Error: command exited with code (\d+)/);
  if (err?.[1]) return Number(err[1]);
  const compact = resultContent.match(/^\(exit (\d+):/);
  if (compact?.[1]) return Number(compact[1]);
  try {
    const parsed = JSON.parse(resultContent) as { exit_code?: unknown };
    if (typeof parsed.exit_code === "number") return parsed.exit_code;
  } catch (error) {
    // plain text
    noteSuppressedError("skill-build-recovery.extractShellResultExitCode", error, "probe");
  }
  return null;
}

export function shellResultOutputText(resultContent: string): string {
  if (resultContent.startsWith("Error: command exited with code ")) {
    return resultContent.replace(/^Error: command exited with code \d+\n?/, "");
  }
  return resultContent;
}
