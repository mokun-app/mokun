/**
 * Who wrote a path last, as far as Mokun's own tool writes know: the stat
 * identity each tool write left behind. A shell command's snapshot diff spans
 * its whole lifetime, so a background shell would otherwise be credited with
 * every tool write in that window. A path whose current identity still equals
 * the one a tool write left is that tool's change; any later writer (a
 * watcher, a codegen step) changes mtime or size and so stays the shell's.
 */

import {
  lstatOrNull,
  sameSignature,
  statSignature,
  type StatSignature
} from "./checkpoint-entry.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";

/**
 * Oldest entries go first; the ledger only has to outlive one shell command.
 * @provenance cap
 */
const MAX_LEDGER_PATHS = 4_096;

type LedgerPaths = Pick<CheckpointPathSpace, "keyOf" | "locate">;

export class ToolWriteLedger {
  private readonly written = new Map<string, StatSignature | null>();

  /** `paths` is read per call: the manager re-roots it on a session switch. */
  constructor(private readonly paths: () => LedgerPaths) {}

  /** Stamp what a tool write left at `filePath` (null = the path is now absent). */
  note(filePath: string): void {
    const located = this.paths().locate(filePath);
    if (located.status !== "tracked") return;
    const key = this.paths().keyOf(located.abs);
    const stat = lstatOrNull(located.abs);
    this.written.delete(key);
    this.written.set(key, stat ? statSignature(stat) : null);
    if (this.written.size > MAX_LEDGER_PATHS) {
      const oldest = this.written.keys().next().value;
      if (oldest !== undefined) this.written.delete(oldest);
    }
  }

  /** True when `filePath` still looks exactly as the last tool write left it. */
  stillAsToolLeftIt(filePath: string): boolean {
    const located = this.paths().locate(filePath);
    if (located.status !== "tracked") return false;
    const key = this.paths().keyOf(located.abs);
    if (!this.written.has(key)) return false;
    const recorded = this.written.get(key) ?? null;
    const stat = lstatOrNull(located.abs);
    if (recorded === null || stat === null) return recorded === null && stat === null;
    return sameSignature(recorded, statSignature(stat));
  }
}
