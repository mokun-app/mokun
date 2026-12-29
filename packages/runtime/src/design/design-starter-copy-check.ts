import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { currentObservedToolResults } from "../utils/tool-call-context.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  readStarterContent,
  showsStarterContent,
  starterSlideIndexes,
  type StarterContent
} from "./design-starter-content.js";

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
 * Starter pages copied into a chat, by real path. While a page still shows the
 * starter's content it is a placeholder, not the user's page: the page listing
 * and the preview draft treat it as absent. An edited copy stops being tracked
 * when its run ends (`settleStarterCopies`): from then on it is the result.
 */
interface TrackedStarter {
  /** Out of `templates/`: a finished design, which may be wanted exactly as it is. */
  template: boolean;
  sha256: string;
  content: StarterContent;
  /** The answer for the file's current bytes, so listings do not reparse them. */
  seen?: { mtimeMs: number; size: number; starter: boolean };
}

const trackedStarters = new Map<string, TrackedStarter>();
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

function textOfFile(abs: string): string | null {
  try {
    return readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-starter-copy-check.read", error, "best-effort");
    return null;
  }
}

/**
 * Whether `read_skill_file` copying from `sourceRel` (a file or folder of the
 * skill) to `to` places a page starter: an HTML page out of the skill's
 * `references/` or `templates/`.
 */
export function isStarterCopy(sourceRel: string, to: string): boolean {
  return /^(references|templates)\//i.test(`${sourceRel}/`) && /\.html?$/i.test(to);
}

/** Remember a fresh starter copy at `abs` of the skill's `sourceRel` (its bytes are the source's). */
export function noteStarterCopy(abs: string, sourceRel: string): void {
  const real = realPathOrNull(abs);
  const sha256 = real === null ? null : digestOf(real);
  const text = real === null ? null : textOfFile(real);
  if (real === null || sha256 === null || text === null) return;
  if (trackedStarters.size >= MAX_TRACKED_STARTERS && !trackedStarters.has(real)) {
    const oldest = trackedStarters.keys().next().value;
    if (oldest !== undefined) trackedStarters.delete(oldest);
  }
  const template = /^templates\//i.test(`${sourceRel}/`);
  trackedStarters.set(real, { template, sha256, content: readStarterContent(text) });
}

function tracked(abs: string): { real: string; entry: TrackedStarter } | null {
  if (trackedStarters.size === 0) return null;
  const real = realPathOrNull(abs);
  const entry = real === null ? undefined : trackedStarters.get(real);
  return real === null || entry === undefined ? null : { real, entry };
}

/** The file at `abs` is a copied starter that still shows the starter's content. */
export function isStarterPage(abs: string): boolean {
  const found = tracked(abs);
  if (!found) return false;
  const { real, entry } = found;
  const stat = statSync(real);
  if (entry.seen?.mtimeMs === stat.mtimeMs && entry.seen.size === stat.size) {
    return entry.seen.starter;
  }
  const text = textOfFile(real);
  const starter =
    digestOf(real) === entry.sha256 || (text !== null && showsStarterContent(entry.content, text));
  entry.seen = { mtimeMs: stat.mtimeMs, size: stat.size, starter };
  return starter;
}

/** Like `isStarterPage`, for a state of the page at `abs` that is not on disk (a draft). */
export function isStarterDraft(abs: string, html: string): boolean {
  const found = tracked(abs);
  return found !== null && showsStarterContent(found.entry.content, html);
}

/** The slide positions of the deck at `abs` that are still the starter's; empty for any other page. */
export function starterSlidesOf(abs: string): Set<number> {
  const found = tracked(abs);
  const text = found ? textOfFile(found.real) : null;
  return found && text !== null ? starterSlideIndexes(found.entry.content, text) : new Set();
}

/**
 * A run under `root` ended: what it edited is the user's page now, whatever it
 * kept of the starter, and so is a template it left as it is. An untouched
 * reference shell stays hidden.
 */
export function settleStarterCopies(root: string): void {
  const realRoot = realPathOrNull(root);
  if (realRoot === null) return;
  for (const [real, entry] of trackedStarters) {
    if (!real.startsWith(`${realRoot}${path.sep}`)) continue;
    if (entry.template || digestOf(real) !== entry.sha256) {
      trackedStarters.delete(real);
    }
  }
}

export function resetStarterCopiesForTests(): void {
  trackedStarters.clear();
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
