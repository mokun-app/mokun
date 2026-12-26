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

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHAT_PROJECT_MANIFEST, chatProjectRootOf } from "../workspace/chat-session-layout.js";
import {
  chatInstructionsForPrompt,
  readChatManifestInstructions,
  type ChatManifestInstructions
} from "./chat-project-instructions.js";
import {
  findHarnessRuleFiles,
  findNestedAgentFiles,
  resolveNearestInstructionFile,
  resolveProjectFile,
  workspaceRootResolved
} from "./project-instruction-files.js";
import {
  MAX_PROJECT_CHARS,
  readBounded,
  readBoundedDetailed,
  safeMtime
} from "./project-instruction-read.js";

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

export { CHAT_PROJECT_MANIFEST };
const GENERIC_CHAT_PROJECT_ID = "default-chat";

const MAX_GLOBAL_CHARS = 6_000;
const MAX_NESTED_BODY_CHARS = 12_000;

interface CacheEntry {
  result: ProjectInstructions;
  fingerprint: string;
  computedAt: number;
  /** Cheap invalidation for GUI/tool writes inside STAT_INTERVAL_MS. */
  chatManifestMtime: number;
}

const cache = new Map<string, CacheEntry>();
const STAT_INTERVAL_MS = 5_000;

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

interface InstructionContributors {
  workspaceRoot: string;
  globalFile: string;
  includeGlobal: boolean;
  chatManifest: ChatManifestInstructions | undefined;
  projectFile: string | undefined;
  nested: string[];
  harnessRules: string[];
}

function instructionFingerprint(input: InstructionContributors): string {
  const { globalFile, includeGlobal, chatManifest, projectFile, nested, harnessRules } = input;
  return [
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
}

/** The prompt sections of every contributing file, in precedence order. */
function buildInstructionSections(input: InstructionContributors): {
  sources: string[];
  parts: string[];
} {
  const { workspaceRoot, globalFile, includeGlobal, chatManifest, projectFile } = input;
  const { nested, harnessRules } = input;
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

  return { sources, parts };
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
  const contributors: InstructionContributors = {
    workspaceRoot,
    globalFile,
    includeGlobal,
    chatManifest,
    projectFile,
    nested,
    harnessRules
  };

  const fingerprint = instructionFingerprint(contributors);
  if (cached && cached.fingerprint === fingerprint) {
    cached.computedAt = Date.now();
    return cached.result;
  }
  const { sources, parts } = buildInstructionSections(contributors);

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

/** Test hook. */
export function clearProjectInstructionsCache(): void {
  cache.clear();
}
