import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { currentObservedToolResults } from "../tools/tool-call-context.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

/**
 * A skill starter copied with `read_skill_file … to` and then left untouched
 * beside the page the chat actually builds shows up as a second page of that
 * folder. After a page write, every single-file copy of this conversation that
 * sits in the written page's folder, is not itself part of the write and still
 * has the source's bytes (the copy result carries their digest) is reported
 * once per run. Report only: nothing is blocked or deleted.
 */

interface StarterCopy {
  abs: string;
  shown: string;
  sha256: string;
}

const reportedByRun = new WeakMap<object, Set<string>>();

/**
 * Starter pages copied into a chat and not yet edited, by real path. The
 * copy's bytes are a placeholder, not the user's page: the page listing and
 * the draft timing treat the file as absent until its bytes change.
 */
const untouchedStarters = new Map<string, string>();
/** @provenance cap */
const MAX_TRACKED_STARTERS = 64;

function realPathOrNull(abs: string): string | null {
  try {
    return realpathSync(abs);
  } catch (error) {
    noteSuppressedError("design-starter-copy-check.realpath", error, "probe");
    return null;
  }
}

/** Whether `read_skill_file` copied `sourceRel` as a page starter (an HTML file of the skill's `references/`). */
export function isStarterSource(sourceRel: string): boolean {
  return /^references\/.+\.html?$/i.test(sourceRel);
}

/** Remember a fresh starter copy at `abs` whose source bytes hash to `sha256`. */
export function noteStarterCopy(abs: string, sha256: string): void {
  const real = realPathOrNull(abs);
  if (real === null) return;
  if (untouchedStarters.size >= MAX_TRACKED_STARTERS && !untouchedStarters.has(real)) {
    const oldest = untouchedStarters.keys().next().value;
    if (oldest !== undefined) untouchedStarters.delete(oldest);
  }
  untouchedStarters.set(real, sha256);
}

/** The file at `abs` is a starter copy whose bytes still equal the source's. */
export function isUntouchedStarterCopy(abs: string): boolean {
  if (untouchedStarters.size === 0) return false;
  const real = realPathOrNull(abs);
  const expected = real === null ? undefined : untouchedStarters.get(real);
  if (real === null || expected === undefined) return false;
  if (digestOf(real) === expected) return true;
  untouchedStarters.delete(real);
  return false;
}

export function resetStarterCopiesForTests(): void {
  untouchedStarters.clear();
}

/** Single-file copies made earlier in this conversation, keyed by absolute path (the latest copy wins). */
function observedStarterCopies(workspaceRoot: string): Map<string, StarterCopy> {
  const copies = new Map<string, StarterCopy>();
  for (const result of currentObservedToolResults()) {
    if (result.toolName !== "read_skill_file") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.content);
    } catch (error) {
      noteSuppressedError("design-starter-copy-check.parse", error, "probe");
      continue;
    }
    if (!isRecord(parsed) || parsed.success !== true) continue;
    const { to, sha256 } = parsed;
    if (typeof to !== "string" || typeof sha256 !== "string") continue;
    const abs = path.resolve(workspaceRoot, to);
    copies.set(abs, { abs, shown: to, sha256 });
  }
  return copies;
}

function digestOf(abs: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(abs)).digest("hex");
  } catch (error) {
    noteSuppressedError("design-starter-copy-check.read", error, "best-effort");
    return null;
  }
}

export function runStarterCopyCheck(input: {
  workspaceRoot: string;
  writes: ReadonlyArray<{ path: string }>;
  /** Scopes the "reported once" memory (the loop context). */
  runKey: object;
  report: (message: string) => void;
}): void {
  const written = input.writes.map((write) => path.resolve(input.workspaceRoot, write.path));
  const pageFolders = new Set(
    written.filter((abs) => /\.html?$/i.test(abs)).map((abs) => path.dirname(abs))
  );
  if (pageFolders.size === 0) return;
  const reported = reportedByRun.get(input.runKey) ?? new Set<string>();
  reportedByRun.set(input.runKey, reported);
  for (const copy of observedStarterCopies(input.workspaceRoot).values()) {
    if (
      written.includes(copy.abs) ||
      reported.has(copy.abs) ||
      !pageFolders.has(path.dirname(copy.abs)) ||
      !existsSync(copy.abs) ||
      digestOf(copy.abs) !== copy.sha256
    ) {
      continue;
    }
    reported.add(copy.abs);
    input.report(
      `[PAGE CHECK] ${copy.shown} is still the untouched starter copied from a skill and sits beside the page you wrote, so it appears as another page of the folder. Build on it instead (edit it in place), or delete it with workspace_delete. This check does not block anything.`
    );
  }
}
