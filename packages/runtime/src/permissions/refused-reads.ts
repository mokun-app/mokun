/**
 * The folders and files outside the project the user refused to open for
 * reading in this chat. The answer is about the place, not the tool that asked:
 * the shell reads broadly without a question, so it is closed to the same paths
 * (`sandbox/closed-reads.ts`) until the user allows them.
 */

import type { ClosedReads } from "../sandbox/types.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";

/** Refused or reopened paths remembered, newest last. @provenance cap */
const REFUSED_READS_MAX = 64;

export class RefusedReads {
  private closed: string[];
  /** Allowed paths inside a folder that stays refused. */
  private reopened: string[];
  /** Refused since the user last wrote: no tool asks about them again. */
  private justRefused: string[] = [];

  constructor(saved?: ClosedReads) {
    this.closed = [...(saved?.closed ?? [])];
    this.reopened = [...(saved?.reopened ?? [])];
  }

  refuse(paths: readonly string[]): void {
    for (const target of paths) {
      this.reopened = this.reopened.filter((open) => !isPathInsideRoot(target, open));
      this.closed = [...this.closed.filter((entry) => entry !== target), target];
    }
    this.closed = this.closed.slice(-REFUSED_READS_MAX);
    this.justRefused = [...new Set([...this.justRefused, ...paths])].slice(-REFUSED_READS_MAX);
  }

  /** The user wrote again, so a question about a refused place may be what they want now. */
  userWrote(): void {
    this.justRefused = [];
  }

  /** The place refused since the user last wrote that holds one of `paths` or lies in one. */
  justRefusedFor(paths: readonly string[]): string | undefined {
    return this.justRefused.find((refused) =>
      paths.some((target) => isPathInsideRoot(refused, target) || isPathInsideRoot(target, refused))
    );
  }

  allow(paths: readonly string[]): void {
    for (const target of paths) {
      this.justRefused = this.justRefused.filter((entry) => !isPathInsideRoot(target, entry));
      this.closed = this.closed.filter((entry) => !isPathInsideRoot(target, entry));
      if (this.closed.some((entry) => isPathInsideRoot(entry, target))) this.reopened.push(target);
    }
    this.reopened = [...new Set(this.reopened)].slice(-REFUSED_READS_MAX);
  }

  current(): ClosedReads {
    return { closed: [...this.closed], reopened: [...this.reopened] };
  }
}
