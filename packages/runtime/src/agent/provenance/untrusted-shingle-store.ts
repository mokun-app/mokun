/**
 * The shingle hashes of the run's untrusted results, bounded, with where each
 * came from and the merged index a lookup searches.
 */

import { commandWindowHashes, holdsAnyShingle, shingleOverlap } from "./tool-result-provenance.js";
import type { ReuseAllowances } from "./reuse-allowances.js";
import { BoundedSet, type ResultOrigin } from "./ledger-support.js";
import type { LedgerScope } from "./untrusted-content-ledger.js";

/**
 * Shingle hashes kept per run: 4 bytes each, 512 KiB, and the merged index a
 * lookup searches is the same size again, so 1.0 MiB in all (the 16,384 hashes
 * of 64 bytes this replaces were 1.0 MB). A result keeps up to 32,768
 * (`tool-result-provenance.ts`), so this holds four of the longest, seven pages
 * of 200,000 characters and five hundred results of ordinary length (3,000
 * characters, 250 shingles). The oldest results go first. Measured with 126,000
 * hashes: rebuilding the index after a change 3.3 ms, scoring a candidate against
 * it 1.6 ms, noting a result of 40,000 characters and scoring 16 ms.
 * @provenance measured
 */
const MAX_LEDGER_SHINGLES = 131_072;
/** Dense windows kept per chat (`commandWindowHashes`): the short lines of about a dozen pages of code and lists. */
// @provenance cap
const MAX_COMMAND_WINDOWS = 131_072;

function mergedIndex(results: readonly Uint32Array[]): Uint32Array {
  const merged = new Uint32Array(results.reduce((sum, hashes) => sum + hashes.length, 0));
  let at = 0;
  for (const hashes of results) {
    merged.set(hashes, at);
    at += hashes.length;
  }
  return merged.sort();
}

export class UntrustedShingleStore {
  /** Shingle hashes of each untrusted result, oldest first. */
  private readonly shingleResults: Uint32Array[] = [];
  private shingleTotal = 0;
  /** Where each stored result came from (absent for attachments and re-read files); leaves with its result. */
  private readonly originOfResult = new WeakMap<Uint32Array, ResultOrigin>();
  /** Every stored hash, ascending; rebuilt when a lookup follows a change. */
  private shingleIndex: Uint32Array | null = null;
  /** Per file: the merged index without its allowed results; emptied with `shingleIndex`. */
  private readonly unapprovedShingleIndex = new Map<string, Uint32Array>();

  /** Every window around the command words of the results (`commandWindowHashes`), oldest dropped first. */
  private readonly commandWindows = new BoundedSet<number>(MAX_COMMAND_WINDOWS);

  constructor(private readonly reuse: ReuseAllowances) {}

  /** A command in a result is found again as a short line, wherever it stood there. */
  noteCommands(content: string): void {
    for (const hash of commandWindowHashes(content)) this.commandWindows.add(hash);
  }

  /** Whether one window of `text` stands in a stored result as it is (`holdsAnyShingle`). */
  holdsStretchOf(text: string, own?: string): boolean {
    return holdsAnyShingle(text, this.merged(), this.commandWindows, own);
  }

  /**
   * The share of `text` that came from outside the project. Its own git history
   * is left out: a resolved conflict or a restored function is made of it.
   */
  outsideOverlap(text: string): number {
    const outside = this.shingleResults.filter((hashes) => !this.originOf(hashes)?.gitHistory);
    return shingleOverlap(text, mergedIndex(outside)).ratio;
  }

  get results(): readonly Uint32Array[] {
    return this.shingleResults;
  }

  get total(): number {
    return this.shingleTotal;
  }

  originOf(hashes: Uint32Array): ResultOrigin | undefined {
    return this.originOfResult.get(hashes);
  }

  setOrigin(hashes: Uint32Array, origin: ResultOrigin): void {
    this.originOfResult.set(hashes, origin);
  }

  /** A changed allowance: the per-file indexes are rebuilt on their next lookup. */
  dropUnapprovedIndexes(): void {
    this.unapprovedShingleIndex.clear();
  }

  note(hashes: Uint32Array): void {
    if (hashes.length === 0) return;
    this.shingleResults.push(hashes);
    this.shingleTotal += hashes.length;
    while (this.shingleTotal > MAX_LEDGER_SHINGLES && this.shingleResults.length > 1) {
      this.shingleTotal -= this.shingleResults.shift()!.length;
    }
    this.shingleIndex = null;
    this.unapprovedShingleIndex.clear();
  }

  merged(scope: LedgerScope = "all"): Uint32Array {
    // A file without an allowance reads everything.
    const allowed = scope === "all" ? undefined : this.reuse.allowanceFor(scope.approvedFor);
    const key = allowed && scope !== "all" ? scope.approvedFor : undefined;
    const cached = key === undefined ? this.shingleIndex : this.unapprovedShingleIndex.get(key);
    if (cached) return cached;
    const results = allowed
      ? this.shingleResults.filter((hashes) => !allowed.results.has(hashes))
      : this.shingleResults;
    const merged = mergedIndex(results);
    if (key === undefined) this.shingleIndex = merged;
    else this.unapprovedShingleIndex.set(key, merged);
    return merged;
  }

  /**
   * The stored result that holds most of `text`'s shingles, and where it came
   * from; undefined when none matches or the best one has no recorded origin.
   * The same scope the assessment ran in, so an allowed source is not named.
   */
  bestOrigin(text: string, scope: LedgerScope = "all"): ResultOrigin | undefined {
    const allowed = scope === "all" ? undefined : this.reuse.allowanceFor(scope.approvedFor);
    let best: { matched: number; hashes: Uint32Array } | undefined;
    for (const hashes of this.shingleResults) {
      if (allowed?.results.has(hashes)) continue;
      const { matched } = shingleOverlap(text, hashes);
      if (matched > (best?.matched ?? 0)) best = { matched, hashes };
    }
    return best ? this.originOfResult.get(best.hashes) : undefined;
  }
}
