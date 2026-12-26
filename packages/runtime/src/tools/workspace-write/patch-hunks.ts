/** A file's text after the hunks of one patch update, matched in order. */

import { cascadeReplace } from "../../utils/replacers.js";
import type { PatchHunk } from "./patch-parse.js";

export type HunkOutcome =
  | { ok: true; content: string }
  | {
      ok: false;
      index: number;
      result: Extract<ReturnType<typeof cascadeReplace>, { ok: false }>;
    };

export function applyPatchHunks(before: string, hunks: readonly PatchHunk[]): HunkOutcome {
  let content = before;
  for (const [index, hunk] of hunks.entries()) {
    const result = cascadeReplace(content, hunk.oldText, hunk.newText);
    if (!result.ok) return { ok: false, index, result };
    content = result.content;
  }
  return { ok: true, content };
}
