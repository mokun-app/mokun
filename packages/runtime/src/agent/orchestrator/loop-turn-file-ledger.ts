import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import { lineBaselineOf, type LineBaseline } from "../line-fingerprint.js";
import type { VerifyPassRecord } from "./verify-repeat-pre-guard.js";
import { createWriteChurnLedger, type WriteChurnLedger } from "./write-churn-policy.js";

/** The write half of the ledger — shared by the run and by sub-agent write booking. */
export interface FileWriteLedger {
  readonly filesModifiedThisSession: Map<string, string>;
  readonly fileWriteGenerations: Map<string, number>;
}

/**
 * Every workspace write (tool, shell effect, sub-agent) books through here.
 * Re-insert so Map order is "least recently written first" — compaction
 * re-attaches the files the agent touched last, not the ones it touched first.
 */
export function recordLedgerFileWrite(ledger: FileWriteLedger, path: string, owner: string): void {
  ledger.filesModifiedThisSession.delete(path);
  ledger.filesModifiedThisSession.set(path, owner);
  ledger.fileWriteGenerations.set(path, (ledger.fileWriteGenerations.get(path) ?? 0) + 1);
}

/**
 * Per-run file read/write bookkeeping — the paths the run touched, how often
 * and in which windows it read them, and each file's pre-write baseline.
 * `LoopTurnContext` extends this so every consumer keeps reading
 * `loopCtx.filesReadThisSession` etc. directly.
 */
export class LoopTurnFileLedger {
  readonly filesReadThisSession = new Set<string>();
  readonly filesModifiedThisSession = new Map<string, string>();
  /** Monotonic per-path generations distinguish repeated writes by the same tool. */
  readonly fileWriteGenerations = new Map<string, number>();

  /** Last passing verify per page + arguments (`verify-repeat-pre-guard.ts`). */
  readonly verifyPasses = new Map<string, VerifyPassRecord>();

  /** Changes whenever any workspace file is written; equal epochs mean an unchanged tree. */
  writeEpoch(): number {
    let epoch = 0;
    for (const generation of this.fileWriteGenerations.values()) epoch += generation;
    return epoch;
  }

  noteFileWrite(path: string, toolName: string): void {
    recordLedgerFileWrite(this, path, toolName);
  }

  /** Written paths, most recent first, then read-only paths (most recent first). */
  recentlyTouchedPaths(limit: number): string[] {
    const written = [...this.filesModifiedThisSession.keys()].reverse();
    const writtenSet = new Set(written);
    const readOnly = [...this.filesReadThisSession].reverse().filter((p) => !writtenSet.has(p));
    return [...written, ...readOnly].slice(0, Math.max(0, limit));
  }
  /**
   * Nested AGENTS.md / AGENTS.override.md rel-paths already admitted this
   * submit (history notices). Root instructions stay on the Epoch baseline.
   */
  readonly admittedNestedInstructionRelPaths = new Set<string>();
  /**
   * Paths created this session (did not exist before the first write).
   * Quality-scan god-file errors arm only for these, or for growth across 650.
   */
  readonly sessionCreatedPaths = new Set<string>();
  /** Line count and line fingerprint immediately before the first write this session (empty if created). */
  readonly sessionFileLineBaseline = new Map<string, LineBaseline>();
  readonly appendFingerprintsByPath = new Map<string, Set<string>>();
  /**
   * Writes that have not yet converged — reverts and writes since the last
   * passing verification. See `write-churn-policy.ts`; cleared by a passing
   * auto-verify in `finalize-turn-qa-gate.ts`.
   */
  readonly writeChurn: WriteChurnLedger = createWriteChurnLedger();
  readonly modifiedPathReadCounts = new Map<string, number>();
  /** Path → last read window fingerprint (offset/anchor/limit); streak for identical windows. */
  readonly identicalReadWindowStreak = new Map<string, number>();
  readonly lastReadWindowFingerprint = new Map<string, string>();
  /**
   * Successful workspace_read count per path since the last successful write to
   * that path — but only RE-READS of an already-seen read window. Distinct
   * windows (new lines) never increment, so exploring a large file one slice at
   * a time is not punished; only re-reading lines the model already received
   * this session is. Counting every read would flag 4 distinct slices of one
   * file.
   */
  readonly pathReadCountSinceWrite = new Map<string, number>();
  /** Path → every read-window fingerprint already returned this session (offset/anchor_line/limit/mode). */
  readonly pathReadWindows = new Map<string, Set<string>>();

  /**
   * Snapshot lines before the first write to `relPath` this session.
   * Missing file → created (baseline 0). Later writes keep the first baseline.
   */
  noteSessionFileWriteBaseline(relPath: string, preWriteContent: string | null): void {
    const rel = normalizeWorkspaceRelPath(relPath);
    if (!rel || this.sessionFileLineBaseline.has(rel)) return;
    if (preWriteContent === null) this.sessionCreatedPaths.add(rel);
    this.sessionFileLineBaseline.set(rel, lineBaselineOf(preWriteContent));
  }

  /** Baseline lengths only — the quality scan's god-file growth compares counts. */
  sessionFileLineCounts(): Map<string, number> {
    return new Map([...this.sessionFileLineBaseline].map(([rel, base]) => [rel, base.lines]));
  }

  /** Read-thrash counters that must not survive the harness removing context. */
  protected clearReadThrashCounters(): void {
    this.modifiedPathReadCounts.clear();
    this.pathReadCountSinceWrite.clear();
    this.pathReadWindows.clear();
    this.identicalReadWindowStreak.clear();
    this.lastReadWindowFingerprint.clear();
  }
}
