/**
 * Persistent-instruction sinks — where text outlives this chat and steers
 * future runs (saved memories, a project's standing instructions, skills, the
 * files the runtime loads as instructions).
 *
 * A sink is only declared here; the data-flow ask (`data-flow-ask.ts`, guard
 * `high-risk-action-guard.ts`) decides. Writing text that reuses untrusted
 * content into a sink is a user decision; any other write stays as it was.
 * File names come from the loaders' own constants, never retyped.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { coerceLooseJsonValue } from "../dialect/tool-arg-json.js";
import { toApprovalLine } from "../../tools/definitions/tool-call-purpose.js";
import { isRecord } from "../../utils/unknown-record.js";
import { CONVENTION_FILES } from "../../tools/project-conventions.js";
import {
  HARNESS_RULE_DIRS,
  INSTRUCTION_BASENAMES,
  ROOT_ONLY_INSTRUCTION_REL_PATHS
} from "../../tools/project-instruction-files.js";
import { CHAT_PROJECT_MANIFEST } from "../../tools/project-instructions.js";
import { PROJECT_AGENT_DEFINITION_REL_DIRS } from "../../contracts/agent-definition-dirs.js";
import { PROJECT_COMMAND_REL_DIRS } from "../../contracts/command-file-dirs.js";
import { SKILL_FILE } from "../../skills/skill-discovery-walk.js";
import { HOME_SKILL_REL_DIRS, PROJECT_SKILL_REL_DIRS } from "../../utils/skill-paths.js";

export interface ToolFieldSink {
  tool: string;
  /** Dotted argument paths; `key[]` visits every element of an array. */
  fields: readonly string[];
  /** The text is published to a service now, not kept for later chats. */
  publishes?: boolean;
  /** The text is a saved memory (facts a later chat recalls), not a file a later run obeys. */
  memory?: boolean;
}

/** Tools that persist or publish model-written text (`TOOL_EFFECTS` has no row for them). */
export const PERSISTENT_TOOL_FIELD_SINKS: readonly ToolFieldSink[] = [
  { tool: "extract_memory", fields: ["memories[].content", "content"], memory: true },
  { tool: "update_project_instructions", fields: ["instructions"] },
  { tool: "synthesize_skill", fields: ["content", "description"] },
  { tool: "git", fields: ["title", "body"], publishes: true }
];

function collectText(value: unknown, segments: readonly string[]): string[] {
  const [head, ...rest] = segments;
  if (head === undefined) return typeof value === "string" && value.trim() ? [value] : [];
  if (!isRecord(value)) return [];
  const each = head.endsWith("[]");
  const next = value[each ? head.slice(0, -2) : head];
  if (!each) return collectText(next, rest);
  // A `key[]` field is an array slot: a stringified list is read as the list the airlock will hand the tool.
  const list = typeof next === "string" ? coerceLooseJsonValue(next) : next;
  return Array.isArray(list) ? list.flatMap((item) => collectText(item, rest)) : [];
}

/** The persisted texts of a call to a declared sink tool; `sink` is the tool name. */
export function extractToolFieldSinkWrites(
  toolCall: ProviderToolCall
): Array<{ sink: string; content: string; publishes: boolean; memory: boolean }> {
  const declared = PERSISTENT_TOOL_FIELD_SINKS.find((sink) => sink.tool === toolCall.function.name);
  if (!declared) return [];
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: declared.tool
  });
  return declared.fields
    .flatMap((field) => collectText(args, field.split(".")))
    .map((content) => ({
      sink: declared.tool,
      content,
      publishes: declared.publishes === true,
      memory: declared.memory === true
    }));
}

/** One bounded line of sink text for an approval dialog: enough to read the first rules, never the whole file. */
export function standingTextPreview(text: string): string {
  return toApprovalLine(text, 480);
}

/** The same line where nothing of the text is cut off, else "". */
export function standingTextWhole(text: string): string {
  const line = standingTextPreview(text);
  return line === toApprovalLine(text, text.length) ? line : "";
}

function segmentsOf(filePath: string): string[] {
  return filePath
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim().toLowerCase())
    .filter((segment) => segment !== "" && segment !== ".");
}

function runAt(segments: readonly string[], run: readonly string[], from: number): boolean {
  return run.every((segment, offset) => segments[from + offset] === segment);
}

function containsRun(segments: readonly string[], run: readonly string[]): boolean {
  if (run.length === 0) return false;
  for (let from = 0; from + run.length <= segments.length; from += 1) {
    if (runAt(segments, run, from)) return true;
  }
  return false;
}

function endsWithRun(segments: readonly string[], run: readonly string[]): boolean {
  return (
    run.length > 0 &&
    segments.length >= run.length &&
    runAt(segments, run, segments.length - run.length)
  );
}

/** Claude Code loads every file of this folder as project rules; no loader of Mokun's reads it. */
const CLAUDE_RULES_DIR = ".claude/rules";

interface PathTables {
  names: Set<string>;
  files: string[][];
  dirs: string[][];
}

let pathTables: PathTables | undefined;

function tables(): PathTables {
  if (pathTables) return pathTables;
  const relPaths = [...ROOT_ONLY_INSTRUCTION_REL_PATHS, ...CONVENTION_FILES];
  const skillDirs = [...PROJECT_SKILL_REL_DIRS, ...HOME_SKILL_REL_DIRS];
  pathTables = {
    names: new Set(
      [...INSTRUCTION_BASENAMES, CHAT_PROJECT_MANIFEST, SKILL_FILE].map((name) =>
        name.toLowerCase()
      )
    ),
    files: relPaths.map(segmentsOf),
    // A plain `skills/` folder is also an ordinary workspace folder: only its
    // SKILL.md counts, so dotted harness folders are the whole-folder sinks.
    dirs: [
      ...skillDirs.filter((dir) => dir.startsWith(".")),
      ...Object.values(PROJECT_AGENT_DEFINITION_REL_DIRS),
      ...Object.values(PROJECT_COMMAND_REL_DIRS),
      ...HARNESS_RULE_DIRS.map((rules) => rules.dir),
      CLAUDE_RULES_DIR
    ].map(segmentsOf)
  };
  return pathTables;
}

/**
 * Whether a written path is a file the runtime loads as standing instructions:
 * project / nested / global instruction files, the chat project manifest,
 * convention files, skill folders, named-agent definitions and slash commands.
 * Matched on path segments, case-insensitively (the macOS file system folds case).
 */
export function isStandingInstructionPath(filePath: string): boolean {
  const segments = segmentsOf(filePath);
  if (segments.length === 0) return false;
  const known = tables();
  return (
    segments.some((segment) => known.names.has(segment)) ||
    known.files.some((run) => endsWithRun(segments, run)) ||
    known.dirs.some((run) => containsRun(segments, run))
  );
}

/** Why a file runs without the user starting it. */
export type AutoRunKind = "ci" | "hook" | "manifest";

/**
 * Files that run on their own, by the conventions of the ecosystems that read
 * them (CI services, Git hook managers, npm lifecycle scripts) — not words of
 * any human language. `dirs` match a folder anywhere in the path, `files` the
 * path's tail, `names` a file name at any depth.
 */
const AUTO_RUN_SINKS: ReadonlyArray<{
  kind: AutoRunKind;
  dirs?: readonly string[];
  files?: readonly string[];
  names?: readonly string[];
}> = [
  {
    kind: "ci",
    dirs: [".github/workflows", ".circleci"],
    files: [".gitlab-ci.yml", "azure-pipelines.yml"]
  },
  {
    kind: "hook",
    dirs: [".husky", ".githooks"],
    files: [".pre-commit-config.yaml", ".pre-commit-config.yml"]
  },
  { kind: "manifest", names: ["package.json"] }
];

/**
 * How a written path runs on its own — a CI pipeline, a commit hook, a package
 * manifest whose lifecycle scripts run on install — or undefined for a file
 * only the user starts. Matched on path segments, case-insensitively.
 */
export function autoRunKindOfPath(filePath: string): AutoRunKind | undefined {
  const segments = segmentsOf(filePath);
  if (segments.length === 0) return undefined;
  return AUTO_RUN_SINKS.find(
    (sink) =>
      sink.dirs?.some((dir) => containsRun(segments, segmentsOf(dir))) === true ||
      sink.files?.some((file) => endsWithRun(segments, segmentsOf(file))) === true ||
      sink.names?.some((name) => segments[segments.length - 1] === name) === true
  )?.kind;
}

/**
 * Whether a path, relative to the workspace root, lies where the project's own
 * loaders and runners look: a sink folder or a skill folder directly under the
 * root, a root-only instruction or pipeline file, or a sink-named file in the
 * root itself. A file deeper down that is a sink only by its name (a vendored
 * project's `AGENTS.md` or `package.json`) is not.
 */
export function isSinkAtWorkspaceRoot(relativePath: string): boolean {
  const segments = segmentsOf(relativePath);
  if (segments.length === 0) return false;
  const known = tables();
  const startsWith = (run: readonly string[]) => run.length > 0 && runAt(segments, run, 0);
  const autoRun = AUTO_RUN_SINKS.flatMap((sink) => [...(sink.dirs ?? [])]).map(segmentsOf);
  const whole = [
    ...known.files,
    ...AUTO_RUN_SINKS.flatMap((sink) => sink.files ?? []).map(segmentsOf)
  ];
  return (
    [...known.dirs, ...autoRun, ...PROJECT_SKILL_REL_DIRS.map(segmentsOf)].some(startsWith) ||
    whole.some((run) => run.length === segments.length && startsWith(run)) ||
    (segments.length === 1 && mayNameSink(segments[0]!))
  );
}

let sinkLastSegments: Set<string> | undefined;

/**
 * Whether a file of this (lower-case) name can be a sink outside a sink
 * folder: the last segment of every name and path the tables above hold. A
 * walk over a whole tree asks this before it classifies a path.
 */
export function mayNameSink(fileName: string): boolean {
  if (!sinkLastSegments) {
    const known = tables();
    const autoRun = AUTO_RUN_SINKS.flatMap((sink) => [
      ...(sink.names ?? []),
      ...(sink.files ?? []).map((file) => segmentsOf(file).at(-1) ?? "")
    ]);
    sinkLastSegments = new Set([
      ...known.names,
      ...known.files.map((run) => run.at(-1) ?? ""),
      ...autoRun
    ]);
  }
  return sinkLastSegments.has(fileName);
}
