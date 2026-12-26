/**
 * Project instruction files — harness-agnostic.
 *
 * Same *class* as AGENTS.md: user-authored standing rules. Repos previously
 * used with Claude Code, Cursor, Gemini CLI, Copilot, Windsurf, or Cline
 * keep working without renaming files. First match in a directory wins
 * (AGENTS.md beats CLAUDE.md in the same folder). Nested bodies are
 * inventoried, then admitted on first touch (history notice — not a prefix
 * rewrite; KV).
 *
 * Lookup:
 *  - Global:  ~/.mokun/AGENTS.md (skipped for generic default-chat workspaces)
 *  - Chat:    .mokun-chat-project.json `instructions` (same class as AGENTS.md)
 *  - Project: first existing file in INSTRUCTION_BASENAMES, then
 *             ROOT_ONLY_INSTRUCTION_REL_PATHS
 *  - Nested:  same basenames below root; nearest directory wins
 *  - Rule dirs (paths only): .cursor/rules, .clinerules, .github/instructions
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHAT_PROJECT_MANIFEST, chatProjectRootOf } from "../workspace/chat-session-layout.js";
import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";
import { readPlainWorkspaceFile } from "../utils/harness-fs.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { truncate } from "../utils/text-utils.js";
import { boundInstructionBody } from "./instruction-section-index.js";

export interface ProjectInstructions {
  /** Combined instruction text ready for prompt injection ("" when none). */
  content: string;
  /** Which files contributed (for UI/debugging). */
  sources: string[];
  /** Changes iff any contributing file changes — safe for prompt cache keys. */
  version: string;
}

export interface NestedInstructionAdmit {
  relPath: string;
  notice: string;
}

/** Same-directory precedence. AGENTS.md is the open convention; others are aliases. */
export const INSTRUCTION_BASENAMES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "CLAUDE.local.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
  ".windsurfrules",
  ".clinerules",
  "mokun.md"
] as const;
export { CHAT_PROJECT_MANIFEST };
const GENERIC_CHAT_PROJECT_ID = "default-chat";

/** Root-only paths (not walked as nested basenames). */
export const ROOT_ONLY_INSTRUCTION_REL_PATHS = [
  path.join(".github", "copilot-instructions.md"),
  path.join(".claude", "CLAUDE.md")
] as const;
/** Codex-shaped bound (32 KiB) — still truncated, never unbounded. */
const MAX_PROJECT_CHARS = 32_768; // @provenance external
const MAX_GLOBAL_CHARS = 6_000;
/**
 * Longest chat project instruction text that is stored: what
 * `update_project_instructions` accepts (the tool card and the handler's
 * refusal share it) and what a save from a client keeps.
 * @provenance cap
 */
export const CHAT_PROJECT_INSTRUCTIONS_MAX_CHARS = 32_000;
/**
 * How much of the chat project instructions every request carries. A longer
 * text shows this much and says how to read the rest, so a long rule book does
 * not weigh on each turn.
 * @provenance cap
 */
const CHAT_INSTRUCTIONS_PROMPT_CHARS = 8_192;
const MAX_NESTED_BODY_CHARS = 12_000;
const NESTED_SCAN_DEPTH = 4; // @provenance cap
const MAX_NESTED_LISTED = 24; // @provenance cap
const SKIP_DIRS = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  "out",
  ".next",
  "vendor",
  "target",
  ".venv",
  "venv"
]);

interface CacheEntry {
  result: ProjectInstructions;
  fingerprint: string;
  computedAt: number;
  /** Cheap invalidation for GUI/tool writes inside STAT_INTERVAL_MS. */
  chatManifestMtime: number;
}

const cache = new Map<string, CacheEntry>();
const STAT_INTERVAL_MS = 5_000;
/** Bytes of one workspace instruction file read before it is cut to its character budget. @provenance cap */
const MAX_INSTRUCTION_FILE_BYTES = 2 * 1024 * 1024;

function safeMtime(filePath: string): number {
  try {
    return statSync(filePath).mtimeMs;
  } catch (error) {
    noteSuppressedError("project-instructions.safeMtime", error, "probe");
    return 0;
  }
}

const warnedRefusals = new Set<string>();

/** One console line per refused file, so a link out of the workspace is not silent. */
function warnRefused(filePath: string): void {
  if (warnedRefusals.has(filePath)) return;
  warnedRefusals.add(filePath);
  console.warn(
    `[project-instructions] ${filePath} links outside this folder or is a credential file; not loaded`
  );
}

interface BoundedRead {
  text: string;
  /** The file exists but the workspace boundary refused it. */
  refused: boolean;
}

/** `root` set: a workspace file, read only while it stays inside that workspace (no link out, no credential). */
function readBoundedDetailed(filePath: string, maxChars: number, root?: string): BoundedRead {
  try {
    let text: string;
    if (root === undefined) {
      text = readFileSync(filePath, "utf8");
    } else {
      const read = readPlainWorkspaceFile(
        root,
        path.relative(root, filePath),
        MAX_INSTRUCTION_FILE_BYTES
      );
      if (!read.ok) {
        if (read.reason === "refused") warnRefused(filePath);
        return { text: "", refused: read.reason === "refused" };
      }
      text = read.text;
    }
    const trimmed = text.trim();
    const raw = neutralizeControlMarkers(trimmed);
    const leading = text.slice(0, text.length - text.trimStart().length);
    const lineOffset = leading.split("\n").length - 1;
    const readPath = root === undefined ? filePath : path.relative(root, filePath);
    return { text: boundInstructionBody(raw, maxChars, readPath, lineOffset), refused: false };
  } catch (error) {
    noteSuppressedError("project-instructions.readBounded", error, "probe");
    return { text: "", refused: false };
  }
}

function readBounded(filePath: string, maxChars: number, root?: string): string {
  return readBoundedDetailed(filePath, maxChars, root).text;
}

interface ChatManifestInstructions {
  id: string;
  instructions: string;
  filePath: string;
  mtime: number;
}

/** Characters of the chat project's current instructions (0 when none). */
export function chatProjectInstructionsLength(workspaceRoot: string): number {
  return readChatManifestInstructions(workspaceRoot)?.instructions.length ?? 0;
}

function readChatManifestInstructions(workspaceRoot: string): ChatManifestInstructions | undefined {
  // A chat session folder reads its project's manifest (chat-session-layout).
  const filePath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
  if (!existsSync(filePath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
      id?: unknown;
      instructions?: unknown;
    };
    return {
      id: typeof parsed.id === "string" ? parsed.id.trim() : "",
      instructions: typeof parsed.instructions === "string" ? parsed.instructions.trim() : "",
      filePath,
      mtime: safeMtime(filePath)
    };
  } catch (error) {
    noteSuppressedError("project-instructions.readChatManifestInstructions", error, "probe");
    return undefined;
  }
}

/** The chat project instructions as the prompt carries them: whole, or their start with the way to the rest. */
function chatInstructionsForPrompt(rawText: string): string {
  const text = neutralizeControlMarkers(rawText);
  if (text.length <= CHAT_INSTRUCTIONS_PROMPT_CHARS) return text;
  const head = truncate(text, CHAT_INSTRUCTIONS_PROMPT_CHARS, "");
  const rest = text.length - head.length;
  return `${head}\n\n[… ${rest} more characters of these instructions are not shown here. They apply too: call list_project_documents to read the instructions in full before you rely on a rule you cannot see above.]`;
}

function isInstructionFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch (error) {
    noteSuppressedError("project-instructions.isInstructionFile", error, "probe");
    return false;
  }
}

function instructionFilesInDir(dir: string): string[] {
  const found: string[] = [];
  for (const name of INSTRUCTION_BASENAMES) {
    if (isInstructionFile(path.join(dir, name))) found.push(name);
  }
  return found;
}

const MAX_HARNESS_RULES_LISTED = 24; // @provenance cap

function listRuleDirFiles(root: string, relDir: string, extensions: readonly string[]): string[] {
  const dir = path.join(root, relDir);
  if (!existsSync(dir)) return [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("project-instructions.listRuleDirFiles", error, "probe");
    return [];
  }
  const want = new Set(extensions.map((ext) => ext.toLowerCase()));
  return entries
    .filter((entry) => {
      if (!entry.isFile()) return false;
      const ext = path.extname(entry.name).toLowerCase();
      return want.has(ext);
    })
    .map((entry) => path.join(relDir, entry.name))
    .sort();
}

function findHarnessRuleFiles(root: string): string[] {
  return [
    ...listRuleDirFiles(root, path.join(".cursor", "rules"), [".mdc"]),
    ...listRuleDirFiles(root, ".clinerules", [".md"]),
    ...listRuleDirFiles(root, path.join(".github", "instructions"), [".md"])
  ].slice(0, MAX_HARNESS_RULES_LISTED);
}

function findNestedAgentFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > NESTED_SCAN_DEPTH || found.length >= MAX_NESTED_LISTED) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("project-instructions.walk", error, "probe");
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_NESTED_LISTED) return;
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const sub = path.join(dir, entry.name);
      for (const name of instructionFilesInDir(sub)) {
        if (found.length >= MAX_NESTED_LISTED) return;
        found.push(path.relative(root, path.join(sub, name)));
      }
      walk(sub, depth + 1);
    }
  };
  walk(root, 1);
  return found.sort();
}

function resolveProjectFile(workspaceRoot: string): string | undefined {
  for (const candidate of INSTRUCTION_BASENAMES) {
    const filePath = path.join(workspaceRoot, candidate);
    if (isInstructionFile(filePath)) return filePath;
  }
  for (const rel of ROOT_ONLY_INSTRUCTION_REL_PATHS) {
    const filePath = path.join(workspaceRoot, rel);
    if (isInstructionFile(filePath)) return filePath;
  }
  return undefined;
}

function workspaceRootResolved(workspaceRoot: string): string {
  return path.resolve(workspaceRoot);
}

/**
 * Closest instruction file below the workspace root for a touched path.
 * Root files stay on the Epoch baseline — this returns only subtree files.
 * Same-directory order matches INSTRUCTION_BASENAMES (AGENTS.md beats CLAUDE.md).
 */
export function resolveNearestInstructionFile(
  workspaceRoot: string,
  relPath: string
): string | undefined {
  const root = workspaceRootResolved(workspaceRoot);
  const trimmed = relPath.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed === "." || trimmed === "/") return undefined;
  const abs = path.resolve(root, trimmed);
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined;

  let dir = abs;
  try {
    if (statSync(abs).isFile()) dir = path.dirname(abs);
  } catch {
    dir = path.dirname(abs);
  }

  while (dir.startsWith(root) && dir !== root) {
    for (const name of INSTRUCTION_BASENAMES) {
      const candidate = path.join(dir, name);
      if (isInstructionFile(candidate)) return path.relative(root, candidate);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

export function loadNestedInstructionNotice(
  workspaceRoot: string,
  relPath: string
): string | undefined {
  const root = workspaceRootResolved(workspaceRoot);
  const abs = path.resolve(root, relPath);
  if (path.relative(root, abs).startsWith("..")) return undefined;
  const body = readBounded(abs, MAX_NESTED_BODY_CHARS, root);
  if (!body) return undefined;
  const subtree = path.dirname(relPath).replace(/\\/g, "/") || ".";
  return [
    `PROJECT INSTRUCTIONS (subtree — overrides parent rules under \`${subtree}/\`)`,
    "",
    `### ${relPath}`,
    body
  ].join("\n");
}

/**
 * First-touch nested instruction files for this batch. Caller records
 * `relPath` on `alreadyAdmitted` after appending the notice to history.
 */
export function collectNestedInstructionAdmits(input: {
  workspaceRoot: string;
  touchedRelPaths: readonly string[];
  alreadyAdmitted: ReadonlySet<string>;
}): NestedInstructionAdmit[] {
  const seen = new Set<string>();
  const admits: NestedInstructionAdmit[] = [];
  for (const touched of input.touchedRelPaths) {
    const nearest = resolveNearestInstructionFile(input.workspaceRoot, touched);
    if (!nearest || input.alreadyAdmitted.has(nearest) || seen.has(nearest)) continue;
    const notice = loadNestedInstructionNotice(input.workspaceRoot, nearest);
    if (!notice) continue;
    seen.add(nearest);
    admits.push({ relPath: nearest, notice });
  }
  return admits;
}

export function loadProjectInstructions(workspaceRoot: string): ProjectInstructions {
  const cached = cache.get(workspaceRoot);
  const chatManifestPath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
  const liveChatManifestMtime = safeMtime(chatManifestPath);
  if (
    cached &&
    Date.now() - cached.computedAt < STAT_INTERVAL_MS &&
    liveChatManifestMtime === cached.chatManifestMtime
  ) {
    return cached.result;
  }

  const globalFile = path.join(os.homedir(), ".mokun", "AGENTS.md");
  const chatManifest = readChatManifestInstructions(workspaceRoot);
  const includeGlobal = chatManifest?.id !== GENERIC_CHAT_PROJECT_ID;
  const projectFile = resolveProjectFile(workspaceRoot);
  const nested = findNestedAgentFiles(workspaceRoot);
  const harnessRules = findHarnessRuleFiles(workspaceRoot);

  const fingerprint = [
    includeGlobal ? globalFile : "",
    includeGlobal ? safeMtime(globalFile) : 0,
    chatManifest?.filePath ?? "",
    chatManifest?.mtime ?? 0,
    chatManifest?.id ?? "",
    projectFile ?? "",
    projectFile ? safeMtime(projectFile) : 0,
    nested.join(","),
    harnessRules.join(",")
  ].join("|");
  if (cached && cached.fingerprint === fingerprint) {
    cached.computedAt = Date.now();
    return cached.result;
  }

  const sources: string[] = [];
  const parts: string[] = [];

  if (includeGlobal) {
    const globalContent = existsSync(globalFile) ? readBounded(globalFile, MAX_GLOBAL_CHARS) : "";
    if (globalContent) {
      sources.push(globalFile);
      parts.push(`### Global instructions (~/.mokun/AGENTS.md)\n${globalContent}`);
    }
  }

  if (chatManifest?.instructions) {
    sources.push(chatManifest.filePath);
    parts.push(
      `### Chat project instructions\n${chatInstructionsForPrompt(chatManifest.instructions)}`
    );
  }

  if (projectFile) {
    const read = readBoundedDetailed(projectFile, MAX_PROJECT_CHARS, workspaceRoot);
    const projectContent = read.refused
      ? `[${path.basename(projectFile)} links outside this folder and was not loaded]`
      : read.text;
    if (projectContent) {
      sources.push(projectFile);
      parts.push(`### Project instructions (${path.basename(projectFile)})\n${projectContent}`);
    }
  }

  if (nested.length > 0) {
    parts.push(
      `### Subdirectory instructions\nThese paths have their own project-instruction file (AGENTS.md, CLAUDE.md, GEMINI.md, …). Mokun admits the nearest one when you first read or edit under that subtree (it overrides the rules above there):\n${nested
        .map((p) => `- ${p}`)
        .join("\n")}`
    );
  }

  if (harnessRules.length > 0) {
    parts.push(
      `### Harness rule files (inventory)\nGlob-scoped Cursor / Cline / Copilot rule files — read with workspace_read when the current files match that rule. Bodies are not inlined:\n${harnessRules
        .map((p) => `- ${p}`)
        .join("\n")}`
    );
  }

  const result: ProjectInstructions = {
    content:
      parts.length > 0
        ? `PROJECT INSTRUCTIONS (user-authored rules — follow these even when they conflict with general defaults)\n\n${parts.join("\n\n")}`
        : "",
    sources,
    version: fingerprint
  };

  cache.set(workspaceRoot, {
    result,
    fingerprint,
    computedAt: Date.now(),
    chatManifestMtime: chatManifest?.mtime ?? 0
  });
  return result;
}

/**
 * Shell commands an AGENTS.md lists (sh fences and backticked bullets), in
 * file order, whatever the headings say — "Tests", "Prüfungen" or "テスト"
 * alike. Raw lines only: the command allowlist + can-run in
 * `resolveProjectTestCommand` decide which one is a check.
 */
export function extractAgentsMdCheckCommands(markdown: string): string[] {
  const commands: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let fenceLang: string | null = null;

  for (const line of lines) {
    if (fenceLang === null && /^#{1,6}\s+/.test(line)) continue;

    const open = line.match(/^```(\w*)/);
    if (open && fenceLang === null) {
      fenceLang = open[1] ?? "";
      continue;
    }
    if (fenceLang !== null && /^```/.test(line)) {
      fenceLang = null;
      continue;
    }
    if (fenceLang !== null) {
      if (!fenceLang || /^(bash|sh|shell|zsh)$/i.test(fenceLang)) {
        const cmd = line.trim().replace(/^\$\s+/, "");
        if (cmd && !cmd.startsWith("#")) commands.push(cmd);
      }
      continue;
    }

    const bullet = line.match(/^\s*[-*]\s+`([^`]+)`/);
    const listed = bullet?.[1]?.trim();
    if (listed) commands.push(listed);
  }
  return commands;
}

/** Checks from the winning project instruction file (not global / nested catalog). */
export function loadProjectCheckCommands(workspaceRoot: string): string[] {
  const file = resolveProjectFile(workspaceRoot);
  if (!file) return [];
  return extractAgentsMdCheckCommands(readBounded(file, MAX_PROJECT_CHARS, workspaceRoot));
}

/** Test hook. */
export function clearProjectInstructionsCache(): void {
  cache.clear();
}
