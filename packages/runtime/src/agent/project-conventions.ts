import { existsSync } from "node:fs";
import path from "node:path";

import type { MemoryRecord } from "../memory/types.js";
import { neutralizeControlMarkers } from "./provenance/control-marker-neutralizer.js";
import { readPlainWorkspaceFile } from "../tools/workspace-write/harness-fs.js";
import { hostGitLearned } from "../tools/host-git.js";
import { gitDeadline } from "../platform/learned-exec.js";
import { isRecord } from "../utils/unknown-record.js";

export const DEFAULT_CONVENTIONS_REL = ".mokun/conventions.md";

/** @provenance cap */
const MAX_CONVENTIONS_FILE_BYTES = 1024 * 1024;

export const CONVENTION_FILES = [
  DEFAULT_CONVENTIONS_REL,
  ".mokun/project-conventions.md",
  "docs/conventions.md"
];

export function loadProjectConventionsFile(workspaceRoot: string): string | null {
  for (const rel of CONVENTION_FILES) {
    const read = readPlainWorkspaceFile(workspaceRoot, rel, MAX_CONVENTIONS_FILE_BYTES);
    if (!read.ok && read.reason === "refused") {
      console.warn(`[project-conventions] ${rel} links outside this folder; not loaded`);
    }
    const content = read.ok ? read.text.trim() : "";
    if (content.length > 0) return content;
  }
  return null;
}

/** @provenance cap — memory bullets one submit shows across both blocks. */
const MAX_MEMORY_BULLETS = 12;

export function extractConventionMemories(memories: MemoryRecord[]): MemoryRecord[] {
  return memories.filter(
    (m) =>
      m.category === "convention" || m.category === "project-structure" || m.category === "decision"
  );
}

/** Workspace-relative file paths a memory names (`src/app/view.ts`, `` `lib/x.py` ``). */
function namedPaths(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?:^|[\s`'"([])((?:[\w.-]+\/)+[\w.-]+\.[A-Za-z0-9]+)\b/g)) {
    const rel = match[1]!;
    if (!rel.startsWith("../") && !/^[a-z]+:\/\//i.test(rel)) found.add(rel);
  }
  return [...found];
}

const IDENTIFIER_CHAIN = /[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(\()?/g;

/**
 * A name only code spells — snake_case, a call `f(`, or two case humps
 * (`getRowCount`). One hump (`GitHub`, `macOS`) or a bare word is too often prose.
 */
function isCodeName(name: string, called: boolean): boolean {
  if (name.length < 3) return false;
  if (called || /[A-Za-z0-9]_[A-Za-z0-9]/.test(name)) return true;
  return (name.match(/[a-z0-9][A-Z]/g)?.length ?? 0) >= 2;
}

/** Code names a memory carries, as the member the tree defines (`Table.to_csv` → `to_csv`). */
function namedIdentifiers(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(IDENTIFIER_CHAIN)) {
    const member = match[0].replace(/\($/, "").split(".").pop()!;
    if (isCodeName(member, match[1] !== undefined)) found.add(member);
  }
  return [...found];
}

/** @provenance cap — tree lookups one submit spends on remembered code names. */
const MAX_IDENTIFIER_PROBES = 32;

/** Whether the tree (tracked or untracked, not ignored) spells `name`; null when git cannot say. */
async function treeSpells(workspaceRoot: string, name: string): Promise<boolean | null> {
  try {
    await hostGitLearned(
      ["grep", "-q", "-w", "-F", "--untracked", "-e", name],
      { cwd: workspaceRoot },
      gitDeadline("grep-identifier", 2_000)
    );
    return true;
  } catch (error) {
    return isRecord(error) && error.code === 1 ? false : null;
  }
}

/**
 * A memory describes a tree that is gone (a reset checkout, a renamed module)
 * when it names a file the workspace no longer has, or when most of the code
 * names it carries are spelled nowhere in the tree.
 */
async function staleMemoryIds(
  memories: readonly MemoryRecord[],
  workspaceRoot: string
): Promise<Set<string>> {
  const stale = new Set<string>();
  const namesOf = new Map<string, string[]>();
  for (const memory of memories) {
    const text = `${memory.topic} ${memory.content}`;
    if (namedPaths(text).some((rel) => !existsSync(path.join(workspaceRoot, rel)))) {
      stale.add(memory.id);
    } else {
      namesOf.set(memory.id, namedIdentifiers(text));
    }
  }
  const probes = [...new Set([...namesOf.values()].flat())].slice(0, MAX_IDENTIFIER_PROBES);
  const spelled = new Map(
    await Promise.all(
      probes.map(async (name) => [name, await treeSpells(workspaceRoot, name)] as const)
    )
  );
  for (const [id, names] of namesOf) {
    const judged = names.filter((name) => spelled.get(name) != null);
    const missing = judged.filter((name) => spelled.get(name) === false);
    if (judged.length > 0 && missing.length * 2 > judged.length) stale.add(id);
  }
  return stale;
}

/** The project's convention-class memories that still describe the tree on disk. */
export async function liveConventionMemories(
  memories: readonly MemoryRecord[],
  workspaceRoot: string
): Promise<MemoryRecord[]> {
  const candidates = extractConventionMemories([...memories]);
  if (candidates.length === 0) return [];
  const stale = await staleMemoryIds(candidates, workspaceRoot);
  return candidates.filter((m) => !stale.has(m.id));
}

function memoryBullets(memories: readonly MemoryRecord[]): string {
  return memories
    .map(
      (m) =>
        `- **${neutralizeControlMarkers(m.topic)}**: ${neutralizeControlMarkers(m.content.trim())}`
    )
    .join("\n");
}

/**
 * The repo's conventions file and the project's memories, in two voices: a
 * remembered rule (`convention`) joins the repo's conventions, a remembered
 * decision or structure note is shown as a note to check, never as a pattern
 * that overrides what the code shows. Callers pass memories already checked
 * against the tree ({@link liveConventionMemories}).
 */
export function formatConventionSection(input: {
  fileContent?: string | null;
  memories?: MemoryRecord[];
}): string | null {
  const live = extractConventionMemories(input.memories ?? []).slice(0, MAX_MEMORY_BULLETS);
  const rules = live.filter((m) => m.category === "convention");
  const notes = live.filter((m) => m.category !== "convention");
  const parts: string[] = [];
  if (input.fileContent?.trim()) {
    parts.push(
      "### Project conventions (from repo)\n" + neutralizeControlMarkers(input.fileContent.trim())
    );
  }
  if (rules.length > 0) parts.push("### Learned conventions (memory)\n" + memoryBullets(rules));
  const sections: string[] = [];
  if (parts.length > 0) {
    sections.push(
      [
        "## PROJECT CONVENTIONS",
        "Follow these repo-specific patterns — they override generic guesses.",
        "",
        ...parts
      ].join("\n")
    );
  }
  if (notes.length > 0) {
    sections.push(
      [
        "## NOTES FROM EARLIER SESSIONS",
        "Recorded in earlier chats of this project; they may be outdated — check the code before relying on them.",
        memoryBullets(notes)
      ].join("\n")
    );
  }
  return sections.length > 0 ? sections.join("\n\n") : null;
}
