// ── Files of the served code workspace ──────────────────────────────────────
// Beside the delivered files of the chats, the global search finds the project's own files by name and path.
import path from "node:path";

import { foldForMatch, segmentWords } from "../utils/text-segmentation.js";
import { withRanges } from "./global-search-hits.js";
import { bestScore, WEIGHT } from "./global-search-match.js";
import type { GlobalSearchHit, WorkspaceFileList } from "./global-search-types.js";

/** Folding every path is the costly part of a keystroke; the list stays the same until a file comes or goes. */
const foldedLists = new WeakMap<readonly string[], string[]>();

function foldedPaths(files: readonly string[]): string[] {
  let folded = foldedLists.get(files);
  if (!folded) {
    folded = files.map(foldForMatch);
    foldedLists.set(files, folded);
  }
  return folded;
}

function fileHit(
  root: string,
  file: string,
  query: string,
  namesProject: boolean
): GlobalSearchHit {
  const title = path.posix.basename(file);
  const folder = path.posix.dirname(file);
  const absolutePath = path.join(root, file);
  const hit: GlobalSearchHit = {
    kind: "artifact",
    id: absolutePath,
    title,
    subtitle: folder === "." ? "" : folder,
    score: query
      ? bestScore(query, [
          [title, WEIGHT.name],
          [file, WEIGHT.path]
        ])
      : 0,
    modifiedAt: 0,
    path: file,
    area: "workspace",
    absolutePath
  };
  if (namesProject) hit.projectName = path.basename(root);
  return hit;
}

/** The best `limit` files whose name or path matches `query`, and how many do; without one the first in path order. */
export function workspaceFileHits(
  list: WorkspaceFileList,
  query: string,
  options: { limit: number; namesProject: boolean }
): { hits: GlobalSearchHit[]; total: number } {
  const needle = foldForMatch(query).trim();
  const terms = segmentWords(needle);
  const folded = foldedPaths(list.files);
  const matched = list.files
    .filter((_, index) => {
      const file = folded[index] ?? "";
      return file.includes(needle) || (terms.length > 1 && terms.every((t) => file.includes(t)));
    })
    .map((file) => fileHit(list.root, file, query, options.namesProject))
    .filter((hit) => !needle || hit.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (needle ? a.id.length - b.id.length : 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  const best = matched.slice(0, options.limit);
  return {
    hits: query ? best.map((hit) => withRanges(hit, query, { title: true, subtitle: true })) : best,
    total: matched.length
  };
}
