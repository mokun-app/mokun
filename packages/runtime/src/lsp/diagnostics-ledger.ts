import path from "node:path";
import { fileURLToPath } from "node:url";

import { LruMap } from "../utils/lru-map.js";
import type { Diagnostic } from "../contracts/lsp-types.js";

export const MAX_DIAGNOSTICS_PER_FILE = 20; // @provenance cap
export const MAX_DIAGNOSTICS_GLOBAL = 100; // @provenance cap

/**
 * Files whose last publish stays recorded. Only a file with a document sync in
 * flight is asked about, so the entries that matter are the recent ones; a
 * forgotten file reads as "not yet published" and waits for its next publish.
 * @provenance cap
 */
export const MAX_TRACKED_PUBLISHES = 4096;

type Waiter = (uri: string) => void;

function normalizeUri(uri: string): string {
  if (uri.startsWith("file://")) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri;
    }
  }
  return path.resolve(uri);
}

export class DiagnosticsLedger {
  private byFile = new Map<string, Diagnostic[]>();
  private totalCount = 0;
  private waiters = new Map<string, Set<Waiter>>();
  /** Monotonic publish counter — orders a publish against a document sync. */
  private seq = 0;
  private publishedAt = new LruMap<string, { seq: number; version?: number }>(
    MAX_TRACKED_PUBLISHES
  );

  /** Sequence number of the newest publish (any file). A sync records it as its "before". */
  currentSeq(): number {
    return this.seq;
  }

  /**
   * True when the server published for this file after `sinceSeq` and — when
   * the server reports document versions — for `version` or newer. A publish
   * that predates the latest sync describes old text and is not fresh.
   */
  hasPublishSince(uri: string, sinceSeq: number, version?: number): boolean {
    const entry = this.publishedAt.get(normalizeUri(uri));
    if (!entry || entry.seq <= sinceSeq) return false;
    if (version !== undefined && entry.version !== undefined) return entry.version >= version;
    return true;
  }

  publish(uri: string, diagnostics: Diagnostic[], version?: number): void {
    const absPath = normalizeUri(uri);
    this.seq += 1;
    this.publishedAt.set(absPath, {
      seq: this.seq,
      ...(typeof version === "number" ? { version } : {})
    });
    const cappedForFile = diagnostics.slice(0, MAX_DIAGNOSTICS_PER_FILE);
    const previous = this.byFile.get(absPath)?.length ?? 0;
    this.totalCount = Math.max(0, this.totalCount - previous) + cappedForFile.length;
    if (cappedForFile.length > 0) this.byFile.set(absPath, cappedForFile);
    else this.byFile.delete(absPath);
    this.enforceGlobalCap();
    this.notifyWaiters(absPath);
  }

  getForUri(uri: string): Diagnostic[] {
    return [...(this.byFile.get(normalizeUri(uri)) ?? [])];
  }

  getForFile(absPath: string): Diagnostic[] {
    return [...(this.byFile.get(path.resolve(absPath)) ?? [])];
  }

  formatReport(absPath: string, workspaceRoot: string): string | null {
    const diagnostics = this.getForFile(absPath);
    if (diagnostics.length === 0) return null;
    const rel = path.relative(workspaceRoot, absPath) || path.basename(absPath);
    return diagnostics
      .map((diagnostic) => {
        const prefix = diagnostic.severity;
        const source = diagnostic.source ? ` (${diagnostic.source})` : "";
        return `${prefix} ${rel}:${diagnostic.line}:${diagnostic.column}${source}: ${diagnostic.message}`;
      })
      .join("\n");
  }

  onWaiter(uri: string, waiter: Waiter): void {
    const key = normalizeUri(uri);
    if (!this.waiters.has(key)) this.waiters.set(key, new Set());
    this.waiters.get(key)!.add(waiter);
  }

  offWaiter(uri: string, waiter: Waiter): void {
    const key = normalizeUri(uri);
    const registered = this.waiters.get(key);
    registered?.delete(waiter);
    if (registered?.size === 0) this.waiters.delete(key);
  }

  private enforceGlobalCap(): void {
    if (this.totalCount <= MAX_DIAGNOSTICS_GLOBAL) return;
    for (const [filePath, diagnostics] of this.byFile.entries()) {
      if (this.totalCount <= MAX_DIAGNOSTICS_GLOBAL) break;
      const overflow = this.totalCount - MAX_DIAGNOSTICS_GLOBAL;
      const nextLength = Math.max(0, diagnostics.length - overflow);
      const removed = diagnostics.length - nextLength;
      if (removed <= 0) continue;
      if (nextLength > 0) this.byFile.set(filePath, diagnostics.slice(0, nextLength));
      else this.byFile.delete(filePath);
      this.totalCount -= removed;
    }
  }

  private notifyWaiters(uri: string): void {
    const waiters = this.waiters.get(uri);
    if (!waiters || waiters.size === 0) return;
    // Clear first: a waiter may re-register for a later publish.
    const pending = [...waiters];
    waiters.clear();
    for (const waiter of pending) waiter(uri);
    if (waiters.size === 0) this.waiters.delete(uri);
  }
}
