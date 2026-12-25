/**
 * The one directory walk and admission rule of the knowledge index. Pure — no
 * database, no content reads — so the sync pass and the folder plan decide
 * identically which files belong to a source set.
 *
 * A folder inside a git repository is walked without the directories its
 * `.gitignore` rules ignore: dependencies, build and collected static output,
 * container data — copies and products of code that lives elsewhere. The
 * workspace watcher leaves the same directories out (`workspace/watch-noise-path.ts`),
 * so a change in one never brings a file back.
 */

import type { Stats } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import {
  loadGitIgnoredDirectories,
  type IgnoredDirectories,
  type IgnoredDirectoryLoader
} from "../workspace/watch-noise-path.js";
import {
  type CandidateFile,
  isCloudPlaceholder,
  isIgnoredDirectory,
  shouldIndexFile
} from "./project-knowledge-helpers.js";
import type {
  KnowledgeWalkSkipped,
  ProjectKnowledgeSource,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type KnowledgeWalkOptions = Required<Omit<ProjectKnowledgeSyncOptions, "sizeBudget">>;
export type KnowledgeWalkStat = Pick<Stats, "size" | "blocks" | "isDirectory" | "isFile">;

export interface KnowledgeWalkResult {
  candidates: CandidateFile[];
  skipped: KnowledgeWalkSkipped;
  /** Online-only files: still in the source, so a stale sweep must keep their rows. */
  cloudOnlyPaths: Set<string>;
  /** Logical size of the candidates. */
  admittedBytes: number;
}

interface WalkState {
  options: KnowledgeWalkOptions;
  statFile: (target: string) => Promise<KnowledgeWalkStat>;
  loadIgnored: IgnoredDirectoryLoader;
  candidates: CandidateFile[];
  seen: Set<string>;
  cloudOnlyPaths: Set<string>;
  admittedBytes: number;
  skipped: KnowledgeWalkSkipped;
}

/**
 * `statFile` and `loadIgnored` are test seams: a dataless placeholder cannot be faked on every
 * file system.
 */
export async function walkKnowledgeSources(
  sources: readonly ProjectKnowledgeSource[],
  options: KnowledgeWalkOptions,
  statFile: WalkState["statFile"] = stat,
  loadIgnored: IgnoredDirectoryLoader = loadGitIgnoredDirectories
): Promise<KnowledgeWalkResult> {
  const state: WalkState = {
    options,
    statFile,
    loadIgnored,
    candidates: [],
    seen: new Set(),
    cloudOnlyPaths: new Set(),
    admittedBytes: 0,
    skipped: { cloudOnlyFiles: 0, cloudOnlyBytes: 0, limitReached: false }
  };
  for (const source of sources) {
    if (state.skipped.limitReached) break;
    const absolute = path.resolve(source.path);
    let rootStat;
    try {
      rootStat = await statFile(absolute);
    } catch (error) {
      noteSuppressedError("project-knowledge-walk.walkKnowledgeSources", error, "probe");
      continue;
    }
    if (rootStat.isDirectory()) {
      await walkDirectory(state, absolute, source);
    } else if (rootStat.isFile()) {
      admitFile(state, absolute, rootStat, source, source.label ?? path.basename(absolute));
    }
  }
  const { candidates, skipped, cloudOnlyPaths, admittedBytes } = state;
  return { candidates, skipped, cloudOnlyPaths, admittedBytes };
}

async function walkDirectory(
  state: WalkState,
  root: string,
  source: ProjectKnowledgeSource
): Promise<void> {
  const ignored: IgnoredDirectories = await state.loadIgnored(root);
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length > 0 && !state.skipped.limitReached) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("project-knowledge-walk.walkDirectory", error, "probe");
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (state.skipped.limitReached) break;
      if (entry.name.startsWith(".")) continue;
      const absolute = path.join(current.dir, entry.name);
      if (entry.isDirectory()) {
        if (
          !isIgnoredDirectory(entry.name, source.kind) &&
          !ignored.has(path.relative(root, absolute).split(path.sep).join("/")) &&
          current.depth < state.options.maxDepth
        ) {
          queue.push({ dir: absolute, depth: current.depth + 1 });
        }
        continue;
      }
      if (!entry.isFile()) continue;
      let fileStat;
      try {
        fileStat = await state.statFile(absolute);
      } catch (error) {
        noteSuppressedError("project-knowledge-walk.walkDirectory-2", error, "probe");
        continue;
      }
      const relative = path.relative(root, absolute);
      admitFile(
        state,
        absolute,
        fileStat,
        source,
        source.label ? `${source.label}/${relative}` : relative
      );
    }
  }
}

/**
 * Admission is decided on the stat alone. A placeholder is counted and left
 * alone — its content is never read, so it is never downloaded — and it does
 * not use up the file cap. The first admissible file past the cap only raises
 * `limitReached`.
 */
function admitFile(
  state: WalkState,
  absolute: string,
  fileStat: KnowledgeWalkStat,
  source: ProjectKnowledgeSource,
  label: string
): void {
  if (!shouldIndexFile(absolute, fileStat.size, state.options.maxFileBytes, source.kind)) return;
  if (isCloudPlaceholder(fileStat)) {
    if (state.cloudOnlyPaths.has(absolute)) return;
    state.cloudOnlyPaths.add(absolute);
    state.skipped.cloudOnlyFiles += 1;
    state.skipped.cloudOnlyBytes += fileStat.size;
    return;
  }
  if (state.seen.has(absolute)) return;
  if (state.candidates.length >= state.options.maxFiles) {
    state.skipped.limitReached = true;
    return;
  }
  state.seen.add(absolute);
  state.candidates.push({ path: absolute, label, kind: source.kind, sizeBytes: fileStat.size });
  state.admittedBytes += fileStat.size;
}
