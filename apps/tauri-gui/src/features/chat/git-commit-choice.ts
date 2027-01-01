/** Which files go into a commit, and of a file in pieces which of its hunks (Swift `GitCommitChoice`). */

import { useState } from "react";
import type { GitCommitFile, GitCommitPort } from "./use-git-commit.js";

/** One place that changed in a file (runtime `ipc/workspace-git-commit-parts.ts`). */
export interface GitCommitHunk {
  id: string;
  /** The hunk as git prints it. */
  text: string;
  /** It holds changes that are not the chat's. */
  otherChanges?: boolean;
}

/** What a commit takes; a file in `parts` gives only the named hunks. */
export interface GitCommitChoice {
  paths: readonly string[];
  parts: ReadonlyArray<{ path: string; hunks: readonly string[] }>;
}

/** A file's hunks once its row was opened; `reason`: why there are none to choose from. */
export type LoadedHunks = { hunks: readonly GitCommitHunk[] } | { reason: string };

/** Per path: the whole file, or the hunks of it that go in. A path without an entry stays out. */
export type Chosen = ReadonlyMap<string, "whole" | ReadonlySet<string>>;

export function startChoice(files: readonly GitCommitFile[]): Chosen {
  const chosen = new Map<string, "whole" | ReadonlySet<string>>();
  for (const { path, included, chatHunks } of files) {
    if (included) chosen.set(path, "whole");
    else if (chatHunks?.length) chosen.set(path, new Set(chatHunks));
  }
  return chosen;
}

/** The choice as the runtime takes it, in the order the card lists the files. */
export function choiceOf(files: readonly GitCommitFile[], chosen: Chosen): GitCommitChoice {
  const paths = files.map((file) => file.path).filter((path) => chosen.has(path));
  const parts = paths.flatMap((path) => {
    const hunks = chosen.get(path);
    return hunks instanceof Set ? [{ path, hunks: [...hunks].sort() }] : [];
  });
  return { paths, parts };
}

export function sameChoice(a: GitCommitChoice, b: GitCommitChoice): boolean {
  return JSON.stringify([a.paths, a.parts]) === JSON.stringify([b.paths, b.parts]);
}

function withEntry(chosen: Chosen, path: string, entry: "whole" | ReadonlySet<string> | null) {
  const next = new Map(chosen);
  if (entry === null) next.delete(path);
  else next.set(path, entry);
  return next;
}

/** A file in pieces or left out becomes whole, a whole one goes. */
export function toggleFile(chosen: Chosen, path: string): Chosen {
  return withEntry(chosen, path, chosen.get(path) === "whole" ? null : "whole");
}

export function holdsHunk(chosen: Chosen, path: string, id: string): boolean {
  const entry = chosen.get(path);
  return entry === "whole" || (entry?.has(id) ?? false);
}

/** All hunks are the whole file again, none leaves it out. `offered`: the file's hunks now. */
export function toggleHunk(
  chosen: Chosen,
  path: string,
  id: string,
  offered: readonly GitCommitHunk[]
): Chosen {
  const next = offered
    .map((hunk) => hunk.id)
    .filter((each) => holdsHunk(chosen, path, each) !== (each === id));
  const entry = next.length === 0 ? null : next.length === offered.length ? "whole" : new Set(next);
  return withEntry(chosen, path, entry);
}

export function useFileChoice(files: readonly GitCommitFile[], readHunks: GitCommitPort["hunks"]) {
  const [chosen, setChosen] = useState<Chosen>(new Map());
  const [hunks, setHunks] = useState<ReadonlyMap<string, LoadedHunks>>(new Map());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // All files is every one but those that may hold credentials.
  const ordinary = files.filter((file) => !file.sensitive).map((file) => file.path);
  const includesAll = ordinary.every((path) => chosen.get(path) === "whole");

  const includesSome = ordinary.some((path) => chosen.has(path));

  const toggleOpen = async (path: string): Promise<void> => {
    const next = new Set(open);
    const closes = next.delete(path);
    if (!closes) next.add(path);
    setOpen(next);
    if (closes || hunks.has(path)) return;
    const found = await readHunks(path).catch(() => ({ reason: "" }));
    setHunks((before) => new Map(before).set(path, found));
  };

  return {
    chosen: choiceOf(files, chosen),
    start: (found: readonly GitCommitFile[]): GitCommitChoice => {
      const first = startChoice(found);
      setChosen(first);
      return choiceOf(found, first);
    },
    /** How much of the file goes in. */
    extent: (path: string): "whole" | "part" | "none" => {
      const entry = chosen.get(path);
      return entry === undefined ? "none" : entry === "whole" ? "whole" : "part";
    },
    toggle: (path: string): void => setChosen(toggleFile(chosen, path)),
    hunksOf: (path: string): LoadedHunks | null => hunks.get(path) ?? null,
    isOpen: (path: string): boolean => open.has(path),
    toggleOpen,
    holdsHunk: (path: string, id: string): boolean => holdsHunk(chosen, path, id),
    toggleHunk: (path: string, id: string): void => {
      const found = hunks.get(path);
      if (found && "hunks" in found) setChosen(toggleHunk(chosen, path, id, found.hunks));
    },
    includesAll,
    includesSome,
    toggleAll: (): void => {
      const kept = includesAll ? [] : [...chosen];
      const all = includesAll ? [] : ordinary.map((path) => [path, "whole"] as const);
      setChosen(new Map([...kept, ...all]));
    }
  };
}
