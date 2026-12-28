import { writeFile } from "node:fs/promises";
import path from "node:path";
import { getIndexedSymbols, reindexSymbolFile } from "./symbol-index.js";
import { describeFoundSymbols, getSymbolRange } from "./symbol-bridge.js";
import type { SymbolLocation, SymbolReplacement } from "./types.js";
import { FileLock } from "../workspace/guards.js";
import { encodeEditable, readTextFile } from "../utils/text-file-codec.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface SymbolEditResult {
  path: string;
  success: boolean;
  message: string;
  /** The edit stayed on disk although the call failed (a rollback that could not restore the file). */
  written?: true;
}

/** Write-plane hooks for multi-file symbol edits. */
export interface SymbolEditHooks {
  /** Called for every file right before it is written; throwing refuses the whole edit. */
  beforeWrite?: (relPath: string) => void;
}

export interface FileRewritePlan {
  relPath: string;
  absPath: string;
  /** New content from the current content; return it unchanged to skip the file. */
  rewrite: (before: string) => string;
  successMessage: string;
}

export interface FileRewriteOutcome {
  ok: boolean;
  results: SymbolEditResult[];
  /** A write landed and its rollback failed — the tree is NOT back to its pre-edit state. */
  dirty: boolean;
}

function failAll(
  plans: FileRewritePlan[],
  message: string,
  stillWritten: readonly string[] = []
): FileRewriteOutcome {
  return {
    ok: false,
    dirty: stillWritten.length > 0,
    results: plans.map((plan) => ({
      path: plan.relPath,
      success: false,
      message,
      ...(stillWritten.includes(plan.relPath) ? { written: true as const } : {})
    }))
  };
}

/**
 * All-or-nothing multi-file rewrite: compute every new content, checkpoint
 * every file (hook), then write; any failure restores the files already
 * written from their in-memory pre-images. A rename that lands in half the
 * files is worse than one that lands in none. Files are written in place: a
 * rename over the target would also replace a file the user made read-only.
 */
export async function commitFileRewrites(
  workspaceRoot: string,
  plans: FileRewritePlan[],
  hooks: SymbolEditHooks = {}
): Promise<FileRewriteOutcome> {
  const ordered = [...plans].sort((a, b) => a.absPath.localeCompare(b.absPath));
  const locked: string[] = [];
  try {
    for (const plan of ordered) {
      await FileLock.acquire(plan.absPath);
      locked.push(plan.absPath);
    }
    const staged: Array<{ plan: FileRewritePlan; before: Buffer; after: Buffer }> = [];
    try {
      for (const plan of plans) {
        const file = await readTextFile(plan.absPath);
        const after = plan.rewrite(file.text);
        if (after === file.text) continue;
        staged.push({ plan, before: file.bytes, after: encodeEditable(after, file.codec) });
      }
    } catch (err) {
      return failAll(plans, unknownErrorMessage(err, "read failed"));
    }
    try {
      for (const { plan } of staged) hooks.beforeWrite?.(plan.relPath);
    } catch (err) {
      return failAll(plans, unknownErrorMessage(err, "checkpoint refused"));
    }
    const written: typeof staged = [];
    try {
      for (const entry of staged) {
        await writeFile(entry.plan.absPath, entry.after);
        written.push(entry);
      }
    } catch (err) {
      const rollbackFailures: string[] = [];
      for (const entry of written.reverse()) {
        try {
          await writeFile(entry.plan.absPath, entry.before);
        } catch {
          rollbackFailures.push(entry.plan.relPath);
        }
      }
      const reason = unknownErrorMessage(err, "write failed");
      return rollbackFailures.length > 0
        ? failAll(
            plans,
            `${reason}; rollback FAILED for ${rollbackFailures.join(", ")}`,
            rollbackFailures
          )
        : failAll(plans, `${reason}; no file was changed (edits rolled back)`);
    }
    for (const { plan } of staged) {
      try {
        await reindexSymbolFile(workspaceRoot, plan.absPath);
      } catch (err) {
        console.warn("[symbol-edit] reindex after write failed:", err);
      }
    }
    return {
      ok: true,
      dirty: false,
      results: staged.map(({ plan }) => ({
        path: plan.relPath,
        success: true,
        message: plan.successMessage
      }))
    };
  } finally {
    for (const absPath of locked) FileLock.release(absPath);
  }
}

function resolvePathsWithinScope(
  occurrences: SymbolLocation[],
  workspaceRoot: string,
  scopePaths: string[]
): SymbolLocation[] {
  const absoluteScopes = scopePaths.map((p) => path.resolve(workspaceRoot, p));
  return occurrences.filter((occ) =>
    absoluteScopes.some((scope) => occ.path === scope || occ.path.startsWith(scope + path.sep))
  );
}

interface PlannedReplacement {
  startIndex: number;
  endIndex: number;
  text: string;
  symbol: string;
}

/** `text` with every line break spelled the way `reference` spells most of its own. */
export function matchLineEndings(text: string, reference: string): string {
  const crlf = reference.match(/\r\n/g)?.length ?? 0;
  const lf = (reference.match(/\n/g)?.length ?? 0) - crlf;
  return text.replace(/\r?\n/g, crlf > lf ? "\r\n" : "\n");
}

/** Ranges that share text cannot both be spliced; null when the set is disjoint. */
function findOverlap(ranges: readonly PlannedReplacement[]): string | null {
  const ordered = [...ranges].sort(
    (a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex
  );
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1]!;
    const next = ordered[i]!;
    if (next.startIndex < prev.endIndex) {
      return prev.startIndex === next.startIndex && prev.endIndex === next.endIndex
        ? `'${prev.symbol}' and '${next.symbol}' resolve to the same range`
        : `'${prev.symbol}' and '${next.symbol}' overlap (one contains part of the other)`;
    }
  }
  return null;
}

function spliceReplacements(before: string, ranges: readonly PlannedReplacement[]): string {
  let content = before;
  for (const r of [...ranges].sort((a, b) => b.startIndex - a.startIndex)) {
    content =
      content.slice(0, r.startIndex) + matchLineEndings(r.text, before) + content.slice(r.endIndex);
  }
  return content;
}

/** One file's replacements resolved against its current symbols: what failed, and the plan or conflict. */
export async function planFileReplacement(
  workspaceRoot: string,
  relPath: string,
  batch: readonly SymbolReplacement[]
): Promise<{ errors: SymbolEditResult[]; conflict?: SymbolEditResult; plan?: FileRewritePlan }> {
  const errors: SymbolEditResult[] = [];
  const absPath = path.resolve(workspaceRoot, relPath);
  let snapshot: string;
  const ranges: PlannedReplacement[] = [];
  try {
    snapshot = (await readTextFile(absPath)).text;
    for (const r of batch) {
      const range = await getSymbolRange(absPath, r.symbol, r.type);
      if (!range) {
        errors.push({
          path: relPath,
          success: false,
          message: `Symbol '${r.symbol}' not found in ${relPath}. ${await describeFoundSymbols(absPath)}`
        });
        continue;
      }
      ranges.push({
        startIndex: range.startIndex,
        endIndex: range.endIndex,
        text: r.text,
        symbol: r.symbol
      });
    }
  } catch (err) {
    errors.push({
      path: relPath,
      success: false,
      message: unknownErrorMessage(err, "replace failed")
    });
    return { errors };
  }
  if (ranges.length === 0) return { errors };
  const overlap = findOverlap(ranges);
  if (overlap) {
    return {
      errors,
      conflict: {
        path: relPath,
        success: false,
        message: `Nothing was written: ${overlap} in ${relPath}. Replace the outer symbol alone, or the inner ones, not both.`
      }
    };
  }
  return {
    errors,
    plan: {
      relPath,
      absPath,
      successMessage: `Successfully replaced symbols ${ranges.map((r) => `'${r.symbol}'`).join(", ")} in ${relPath}. Hash anchors for these symbols are now stale.`,
      rewrite: (before) => {
        if (before !== snapshot) throw new Error(`${relPath} changed while the edit was planned`);
        return spliceReplacements(before, ranges);
      }
    }
  };
}

export async function applySymbolReplacements(
  workspaceRoot: string,
  replacements: SymbolReplacement[],
  validatePath: (relPath: string) => string
): Promise<SymbolEditResult[]> {
  const fileBatches = new Map<string, SymbolReplacement[]>();
  for (const r of replacements) {
    const abs = validatePath(r.path);
    const rel = path.relative(workspaceRoot, abs);
    if (!fileBatches.has(rel)) fileBatches.set(rel, []);
    fileBatches.get(rel)!.push({ ...r, path: rel });
  }

  const results: SymbolEditResult[] = [];
  const plans: FileRewritePlan[] = [];
  const conflicts: SymbolEditResult[] = [];

  for (const [relPath, batch] of fileBatches) {
    const planned = await planFileReplacement(workspaceRoot, relPath, batch);
    results.push(...planned.errors);
    if (planned.conflict) conflicts.push(planned.conflict);
    if (planned.plan) plans.push(planned.plan);
  }

  if (conflicts.length > 0) {
    const skipped = plans.map((plan) => ({
      path: plan.relPath,
      success: false,
      message: "Nothing was written: another file in this call has conflicting replacements."
    }));
    return [...results, ...conflicts, ...skipped];
  }
  if (plans.length === 0) return results;
  const outcome = await commitFileRewrites(workspaceRoot, plans);
  const reported = new Set(outcome.results.map((r) => r.path));
  const unchanged = plans
    .filter((plan) => outcome.ok && !reported.has(plan.relPath))
    .map((plan) => ({ path: plan.relPath, success: true, message: plan.successMessage }));
  return [...results, ...outcome.results, ...unchanged];
}

const IDENTIFIER_PART = /[\p{ID_Continue}$\u200C\u200D]/u;

/** Where `symbol` stands as a whole identifier on `line`, nearest to `column`; -1 when nowhere. */
function identifierNear(line: string, symbol: string, column: number): number {
  let best = -1;
  for (let at = line.indexOf(symbol); at >= 0; at = line.indexOf(symbol, at + 1)) {
    const before = line[at - 1];
    const after = line[at + symbol.length];
    if ((before && IDENTIFIER_PART.test(before)) || (after && IDENTIFIER_PART.test(after)))
      continue;
    if (best < 0 || Math.abs(at - column) < Math.abs(best - column)) best = at;
  }
  return best;
}

/**
 * Rename the indexed occurrences of `existingSymbol` in `content`. The index
 * is a hint, not the truth: one place may be listed twice (a definition and
 * its export), and its column may lag the file or count another unit. Each
 * occurrence is renamed where the identifier actually stands on its line, at
 * most once, and each line keeps its own line ending.
 */
export function renameOccurrences(
  content: string,
  occurrences: readonly Pick<SymbolLocation, "startLine" | "startColumn">[],
  existingSymbol: string,
  newSymbol: string
): { content: string; applied: number } {
  // Lines sit at even indices, their line endings at the odd ones.
  const parts = content.split(/(\r?\n)/);
  const columnsByLine = new Map<number, Set<number>>();
  for (const occ of occurrences) {
    const line = parts[occ.startLine * 2];
    if (line === undefined) continue;
    const at = identifierNear(line, existingSymbol, occ.startColumn);
    if (at < 0) continue;
    const columns = columnsByLine.get(occ.startLine) ?? new Set<number>();
    columns.add(at);
    columnsByLine.set(occ.startLine, columns);
  }
  let applied = 0;
  for (const [lineIndex, columns] of columnsByLine) {
    let line = parts[lineIndex * 2]!;
    for (const at of [...columns].sort((a, b) => b - a)) {
      line = line.slice(0, at) + newSymbol + line.slice(at + existingSymbol.length);
      applied += 1;
    }
    parts[lineIndex * 2] = line;
  }
  return { content: parts.join(""), applied };
}

export async function applySymbolRename(
  workspaceRoot: string,
  existingSymbol: string,
  newSymbol: string,
  scopePaths: string[],
  validatePath: (relPath: string) => string,
  hooks: SymbolEditHooks = {}
): Promise<{ results: SymbolEditResult[]; occurrenceCount: number }> {
  for (const scope of scopePaths) validatePath(scope);

  const occurrences = resolvePathsWithinScope(
    getIndexedSymbols(workspaceRoot, existingSymbol),
    workspaceRoot,
    scopePaths
  );

  if (occurrences.length === 0) {
    return {
      results: [
        {
          path: scopePaths.join(", "),
          success: false,
          message: `No occurrences of symbol '${existingSymbol}' found in the specified paths.`
        }
      ],
      occurrenceCount: 0
    };
  }

  const fileBatches = new Map<string, SymbolLocation[]>();
  for (const occ of occurrences) {
    const rel = path.relative(workspaceRoot, occ.path);
    if (!fileBatches.has(rel)) fileBatches.set(rel, []);
    fileBatches.get(rel)!.push(occ);
  }
  for (const rel of fileBatches.keys()) validatePath(rel);

  const counts = new Map<string, number>();
  const plans: FileRewritePlan[] = [...fileBatches].map(([relPath, batch]) => ({
    relPath,
    absPath: path.resolve(workspaceRoot, relPath),
    successMessage: `Renamed ${batch.length} occurrence(s) of '${existingSymbol}' to '${newSymbol}' in ${relPath}.`,
    rewrite: (content) => {
      const renamed = renameOccurrences(content, batch, existingSymbol, newSymbol);
      counts.set(relPath, renamed.applied);
      return renamed.content;
    }
  }));

  const outcome = await commitFileRewrites(workspaceRoot, plans, hooks);
  const occurrenceCount = outcome.ok ? [...counts.values()].reduce((sum, n) => sum + n, 0) : 0;
  return { results: outcome.results, occurrenceCount };
}
