/**
 * Per-file allowances for writing untrusted content: which stored results and
 * embedding windows the user let a write to that file reuse, and the open write
 * questions that would grant them.
 */

import { MAX_OFFERED_CALLS } from "./ledger-support.js";

/**
 * Files of one chat that hold a write allowance.
 * @provenance cap
 */
const MAX_REUSE_PATHS = 64;

export interface ReuseAllowance {
  results: WeakSet<Uint32Array>;
  vectors: WeakSet<number[]>;
}

export class ReuseAllowances {
  /** Per file: the results and windows the user allowed writes to it to reuse; a dropped entry leaves with its array. */
  private readonly byPath = new Map<string, ReuseAllowance>();
  /** The file and sources each open write question (by call id) would allow. */
  private readonly offered = new Map<
    string,
    { path: string; results: Uint32Array[]; vectors: number[][] }
  >();

  allowanceFor(path: string): ReuseAllowance | undefined {
    return this.byPath.get(path);
  }

  /** The write question for this call names these sources for `path`; a yes allows them. */
  offer(callId: string, path: string, results: Uint32Array[], vectors: number[][]): void {
    this.offered.delete(callId);
    this.offered.set(callId, { path, results, vectors });
    while (this.offered.size > MAX_OFFERED_CALLS) {
      this.offered.delete(this.offered.keys().next().value!);
    }
  }

  /** The user answered the call's write question; true when a yes changed an allowance. */
  settle(callId: string, allowed: boolean): boolean {
    const reuse = this.offered.get(callId);
    this.offered.delete(callId);
    if (!allowed || !reuse) return false;
    const held = this.byPath.get(reuse.path) ?? {
      results: new WeakSet<Uint32Array>(),
      vectors: new WeakSet<number[]>()
    };
    for (const hashes of reuse.results) held.results.add(hashes);
    for (const vector of reuse.vectors) held.vectors.add(vector);
    this.byPath.delete(reuse.path);
    this.byPath.set(reuse.path, held);
    while (this.byPath.size > MAX_REUSE_PATHS) {
      this.byPath.delete(this.byPath.keys().next().value!);
    }
    return true;
  }
}
